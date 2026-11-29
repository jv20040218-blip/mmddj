import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,'../../..');
const pw=process.env.PLAYWRIGHT_CORE||'C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core';
const {chromium}=await import('file://'+pw.replaceAll('\\','/')+'/index.mjs');
const server=spawn(process.execPath,[path.join(dir,'server.cjs')],{cwd:root,stdio:['ignore','pipe','inherit']});
let browser;const checks=[];
function check(name,value,detail){checks.push({name,ok:!!value});console.log((value?'PASS ':'FAIL ')+name+(detail?' '+JSON.stringify(detail):''));}
try{
 const port=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('server timeout')),10000);server.stdout.on('data',b=>{const m=b.toString().match(/"port":(\d+)/);if(m){clearTimeout(t);resolve(Number(m[1]));}});});
 browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 const page=await browser.newPage({viewport:{width:768,height:1024}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 let uploaded=null;
 await page.route('**/api/files/upload',async route=>{uploaded=JSON.parse(route.request().postData());await route.fulfill({status:200,contentType:'application/json',body:'{"path":"user/files/ark-console-diagnostic.txt"}'});});
 await page.goto('http://127.0.0.1:'+port+'/srcdoc-host.html');
 await page.addStyleTag({content:'html{-webkit-transform:translateZ(0)}body{margin:0;height:100vh;height:100dvh;position:fixed;overflow:hidden}'});
 await page.waitForFunction(()=>!!document.querySelector('#ark-ui-root'),null,{timeout:15000});
 await page.evaluate(async()=>{
  window.SillyTavern={getContext:()=>({chat:[{mes:'NEVER INCLUDE CHAT TEXT'}],getRequestHeaders:()=>({'Content-Type':'application/json'})})};
  const m=await import('/console_diagnostics.js');m.installConsoleDiagnostics(window);
  window.__ARK_CONSOLE_CONTROL__.dispose();document.querySelectorAll('iframe,#ark-ui-root').forEach(n=>n.remove());
 });
 await page.getByText('📖 控制台开关',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#ark-console-diagnosis p')?.textContent.includes('诊断已保存'),null,{timeout:5000});
 check('physical failure shows an independent diagnostic window',await page.locator('#ark-console-diagnosis').count()===1);
 const box=await page.evaluate(()=>{const b=document.querySelector('#ark-console-diagnosis').getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),vw:innerWidth,vh:innerHeight};});
 check('diagnostic window uses the real viewport, not a zero-height html',box.h>box.vh*0.5&&box.w>box.vw*0.5,box);
 check('report uses the Tavern private file endpoint',uploaded?.name==='ark-console-diagnostic.txt');
 const report=JSON.parse(Buffer.from(uploaded.data,'base64').toString('utf8'));
 check('report records missing controller',report.controller===false);
 check('report records the zero-height host page',report.page&&report.page.htmlHeight===0&&report.page.bodyPosition==='fixed',report.page);
 check('no chat text is collected',!JSON.stringify(report).includes('NEVER INCLUDE CHAT TEXT'));
 await page.getByText('关闭诊断',{exact:true}).click();check('diagnostic window can close',await page.locator('#ark-console-diagnosis').count()===0);
}catch(e){check('srcdoc path completed',false);console.error(e.stack);}
finally{if(browser)await browser.close();server.kill();}
const passed=checks.filter(c=>c.ok).length;console.log(`${passed}/${checks.length} assertions passed`);process.exitCode=passed===checks.length?0:1;
