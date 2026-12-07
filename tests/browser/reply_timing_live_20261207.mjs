// Real static assets and same-origin browser integration; generation transport is intercepted locally.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),pack=path.dirname(repo);
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const cred=JSON.parse((await fs.readFile(path.join(pack,'06_私密交接包/01_当前连接凭据/连接凭据.json'),'utf8')).replace(/^\uFEFF/,''));
const st=cred.server.sillytavern,base=st.url.replace(/\/$/,''),prefix='/scripts/extensions/third-party/ark-performance-monitor/';
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const context=await browser.newContext({httpCredentials:{username:st.user,password:st.password}}),files={};
 for(const name of ['index.js','monitor.js','manifest.json','reply-timing.js','reply.html']){
  const response=await context.request.get(base+prefix+name);assert.equal(response.status(),200);
  const local=await fs.readFile(path.join(repo,'extensions/ark-performance-monitor',name));
  const sha=b=>createHash('sha256').update(b).digest('hex');assert.equal(sha(await response.body()),sha(local));files[name]=sha(local);
 }
 const page=await context.newPage({viewport:{width:390,height:844}});let intercepted=0;
 await page.route(base+'/ark-reply-readonly-check',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="extensions_settings2"></div>'}));
 await page.route(base+'/api/backends/chat-completions/generate',r=>{intercepted++;return r.fulfill({contentType:'text/event-stream',body:'data: fixture\n\ndata: [DONE]\n\n'});});
 await page.goto(base+'/ark-reply-readonly-check');
 const result=await page.evaluate(async prefix=>{
  const handlers=new Map(),keys=['GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED','STREAM_TOKEN_RECEIVED','CHARACTER_MESSAGE_RENDERED'];
  const emit=(key,...args)=>{for(const fn of handlers.get(key)||[])fn(...args)};
  window.SillyTavern={getContext:()=>({eventTypes:Object.fromEntries(keys.map(k=>[k,k])),eventSource:{on:(k,fn)=>handlers.set(k,[...(handlers.get(k)||[]),fn]),off:()=>{}}})};
  await import(prefix+'index.js?verify=20261207');
  const m=window.__ARK_PERFORMANCE_MONITOR__;m.setEnabled(false);
  emit('GENERATION_STARTED','normal',{},false);
  const r=await fetch('/api/backends/chat-completions/generate',{method:'POST'});const content=await r.text();
  emit('STREAM_TOKEN_RECEIVED','fixture');emit('GENERATION_ENDED');
  const report=await m.replyTiming.exportReport();
  return {version:m.version,format:report.format,requests:report.records[0].requests.length,status:report.records[0].requests[0].status,
   bytes:report.records[0].requests[0].bytes,unchanged:content==='data: fixture\n\ndata: [DONE]\n\n',noBodyLogged:!JSON.stringify(report).includes('data: fixture')};
 },prefix);
 assert.equal(result.version,'1.0.4');assert.equal(result.format,'ark-reply-timing-v1');assert.equal(result.requests,1);
 assert.equal(result.status,200);assert.equal(result.unchanged,true);assert.equal(result.noBodyLogged,true);assert.equal(intercepted,1);
 await page.waitForSelector('#ark-reply-timing-settings');
 await page.goto(base+prefix+'reply.html');await page.waitForFunction(()=>document.querySelector('[data-results]')?.textContent.includes('首批数据'));
 assert.equal(await page.evaluate(()=>!!window.__ARK_PERFORMANCE_MONITOR__),false);
 const receipt={files,http_hash_checks:5,integration:result,independent_page:true,generation_requests_intercepted:intercepted,
  live_generation_requests:0,model_calls:0,player_server_data_writes:0,fullAppUI:false,realTablet:false};
 await fs.writeFile(path.join(pack,'08_运维与验收/当前版本核验/reply_timing_http_browser_20261207.json'),JSON.stringify(receipt,null,2));
 console.log(JSON.stringify(receipt));
}finally{await browser.close();}
