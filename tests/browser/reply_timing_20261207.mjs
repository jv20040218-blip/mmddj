import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
let requests=0,cancelled=0;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){
  res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;margin:16px}button{min-height:44px;margin:4px}dd{margin:0}summary{cursor:pointer}</style><div id="extensions_settings2"></div><button id="send_but">发送</button><textarea id="send_textarea"></textarea><script type="module">
  const handlers=new Map();window.emit=(name,...args)=>{for(const fn of handlers.get(name)||[])fn(...args)};
  const types=Object.fromEntries(['GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED','STREAM_TOKEN_RECEIVED','CHAT_CHANGED','CHARACTER_MESSAGE_RENDERED'].map(x=>[x,x]));
  window.SillyTavern={getContext:()=>({eventTypes:types,eventSource:{on:(n,fn)=>handlers.set(n,[...(handlers.get(n)||[]),fn]),off:(n,fn)=>handlers.set(n,(handlers.get(n)||[]).filter(f=>f!==fn))}})};
  const {installPerformanceMonitor}=await import('/monitor.js');window.monitor=installPerformanceMonitor(window);window.ready=true;</script>`);return;
 }
 if(url.pathname==='/api/backends/chat-completions/generate'){
  requests++;req.resume();let ended=false;res.on('close',()=>{if(!ended)cancelled++;});
  if(url.searchParams.has('fail')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"PRIVATE_ERROR"}');return;}
  setTimeout(()=>{if(res.destroyed)return;res.writeHead(200,{'Content-Type':'text/event-stream'});res.flushHeaders();
   setTimeout(()=>{if(!res.destroyed)res.write(': keepalive\n\n');},80);
   setTimeout(()=>{if(!res.destroyed)res.write('data: PRIVATE_REPLY\n\n');},280);
   setTimeout(()=>{if(!res.destroyed){ended=true;res.end('data: [DONE]\n\n');}},500);
  },120);return;
 }
 try{const file=path.join(repo,'extensions/ark-performance-monitor',path.basename(url.pathname));res.setHeader('Content-Type',file.endsWith('.html')?'text/html':'application/javascript');res.end(await fs.readFile(file));}
 catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
let checks=0;function check(name,ok){assert.ok(ok,name);checks++;console.log('PASS '+name);}
try{
 const context=await browser.newContext({acceptDownloads:true});const page=await context.newPage({viewport:{width:1200,height:900}});
 await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>window.ready);
 const result=await page.evaluate(async()=>{
  monitor.setEnabled(false);document.querySelector('#send_but').click();emit('GENERATION_STARTED','normal',{},false);
  await new Promise(r=>setTimeout(r,200));
  const r=await fetch('/api/backends/chat-completions/generate',{method:'POST',body:'PRIVATE_PROMPT'});
  const reader=r.body.getReader(),decoder=new TextDecoder();let text='';
  while(true){const p=await reader.read();if(p.done)break;const chunk=decoder.decode(p.value);text+=chunk;if(chunk.includes('PRIVATE_REPLY'))emit('STREAM_TOKEN_RECEIVED','PRIVATE_REPLY');}
  emit('CHARACTER_MESSAGE_RENDERED');await new Promise(r=>setTimeout(r,120));emit('GENERATION_ENDED');
  return {text,reply:await monitor.replyTiming.exportReport(),main:await monitor.exportReport()};
 });
 const row=result.reply.records[0];
 check('normal stream is unchanged and fetched only once',result.text.includes('PRIVATE_REPLY')&&requests===1);
 check('independent detector works while old monitor is paused',row.requests.length===1&&!result.main.records.some(r=>r.kind==='request_start'&&r.path.endsWith('/generate')));
 check('preparation, headers, first bytes and first text are distinct',row.stages.preparation_ms>=180&&row.stages.first_headers_ms>=90&&row.stages.first_data_ms>row.stages.first_headers_ms+40&&row.stages.first_content_ms>row.stages.preparation_ms+row.stages.first_data_ms+100);
 check('tail is separately recorded',row.stages.finishing_ms>=100);
 check('no prompt or response content retained',!JSON.stringify(result.reply).includes('PRIVATE_'));
 await page.waitForSelector('#ark-reply-timing-settings');await page.locator('#ark-reply-timing-settings summary').first().click();
 check('independent panel has readable stages',(await page.locator('#ark-reply-timing-settings').innerText()).includes('发送前酒馆准备'));
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出回复耗时',exact:true}).click();
 const file=await download,stream=await file.createReadStream();let text='';for await(const b of stream)text+=b.toString();
 check('separate export contains only reply reports',JSON.parse(text).format==='ark-reply-timing-v1'&&!text.includes('PRIVATE_'));
 await page.setViewportSize({width:390,height:844});
 check('panel fits 390px viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(repo,'tests/browser/reply_timing_390_20261207.png'),fullPage:true});
 const abort=await page.evaluate(async()=>{
  emit('GENERATION_STARTED','normal',{},false);const controller=new AbortController();
  const r=await fetch('/api/backends/chat-completions/generate',{method:'POST',signal:controller.signal});
  const reader=r.body.getReader();await reader.read();controller.abort();try{while(!(await reader.read()).done){}}catch{}
  emit('GENERATION_STOPPED');return monitor.replyTiming.exportReport();
 });
 check('abort remains stopped or failed and reaches upstream',abort.records[0].outcome!=='complete');
 await new Promise(r=>setTimeout(r,50));check('upstream stream is cancelled',cancelled>=1);
 await page.reload();await page.waitForFunction(()=>window.ready);const history=await page.evaluate(()=>monitor.replyTiming.exportReport());
 check('independent history survives reload',history.records.some(r=>r.id===row.id));
 await page.evaluate(async()=>{
  emit('GENERATION_STARTED','normal',{},false);const r=await fetch('/api/backends/chat-completions/generate?fail=1',{method:'POST'});await r.json();emit('GENERATION_ENDED');
 });
 const failed=await page.evaluate(()=>monitor.replyTiming.exportReport());check('HTTP 503 is never success',failed.records[0].requests[0].status===503&&failed.records[0].verdict.includes('失败'));
 await page.locator('#ark-reply-timing-settings summary').first().click();
 await page.getByRole('button',{name:'暂停／继续检测',exact:true}).click();
 const noRecord=await page.evaluate(async()=>{const before=(await monitor.replyTiming.exportReport()).records.length;
  emit('GENERATION_STARTED','normal',{},false);await (await fetch('/api/backends/chat-completions/generate',{method:'POST'})).text();emit('GENERATION_ENDED');
  return before===(await monitor.replyTiming.exportReport()).records.length;});check('independent pause stops recording',noRecord);
 await page.goto('http://127.0.0.1:'+server.address().port+'/scripts/extensions/third-party/ark-performance-monitor/reply.html');
 await page.waitForFunction(()=>document.querySelector('[data-results]')?.textContent.includes('首批数据'));
 check('standalone page reads history without loading the main monitor',await page.evaluate(()=>!window.__ARK_PERFORMANCE_MONITOR__));
 await fs.writeFile(path.join(repo,'tests/browser/reply_timing_result_20261207.json'),JSON.stringify({checks,realBrowser:true,server:'local fixture',realModel:false,realTablet:false,sample:row},null,2));
 console.log(checks+'/'+checks+' reply browser checks passed');
}finally{await browser.close();await new Promise(r=>server.close(r));}
