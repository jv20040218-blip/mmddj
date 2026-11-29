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
 await page.goto('http://127.0.0.1:'+port+'/srcdoc-host.html');
 await page.addStyleTag({content:'html{-webkit-transform:translateZ(0)}body{margin:0;height:100vh;height:100dvh;position:fixed;overflow:hidden}#ark-ui-root.ark-console-fullscreen{height:100%!important;width:100%!important}'});
 await page.waitForFunction(()=>document.querySelectorAll('.qr--button').length===1,null,{timeout:15000});
 const child=page.frames().find(f=>f.url()==='about:srcdoc');
 check('actual srcdoc frame uses null location origin',await child.evaluate(()=>location.origin)==='null');
 await page.waitForFunction(()=>!!document.querySelector('#ark-ui-root'),null,{timeout:5000}).catch(()=>{});
 check('srcdoc boots before data extension publishes its base URL',await page.locator('#ark-ui-root').count()===1,errors);
 await page.getByText('📖 控制台开关',{exact:true}).click();await page.waitForTimeout(150);
 check('physical saved helper button opens the srcdoc-owned console',await page.evaluate(()=>{const r=document.querySelector('#ark-ui-root');return !!r&&getComputedStyle(r).display!=='none';}));
 const size=await page.evaluate(()=>{const r=document.querySelector('#ark-ui-root'),b=r&&r.getBoundingClientRect();return r?{w:Math.round(b.width),h:Math.round(b.height),vw:innerWidth,vh:innerHeight,parent:r.parentElement===document.body}:null;});
 check('console fills the viewport when html height is 0',size&&size.parent&&size.h>size.vh*0.8&&size.w>size.vw*0.8,size);
 await page.getByText('📖 控制台开关',{exact:true}).click();await page.waitForTimeout(600);
 await page.getByText('📖 控制台开关',{exact:true}).click();await page.waitForTimeout(600);
 const reopened=await page.evaluate(()=>{const r=document.querySelector('#ark-ui-root'),b=r&&r.getBoundingClientRect();return r?{display:getComputedStyle(r).display,h:Math.round(b.height),vh:innerHeight}:null;});
 check('one tap toggles once and reopens at full height',reopened&&reopened.display!=='none'&&reopened.h>reopened.vh*0.8,reopened);
 await page.getByText('📖 控制台开关',{exact:true}).click();await page.waitForTimeout(600);
 await page.evaluate(()=>document.dispatchEvent(new CustomEvent('ark:system-toggle')));
 await page.getByText('📖 控制台开关',{exact:true}).click();await page.waitForTimeout(600);
 const dedup=await page.evaluate(()=>{const r=document.querySelector('#ark-ui-root'),b=r&&r.getBoundingClientRect();return r?{display:getComputedStyle(r).display,h:Math.round(b.height),vh:innerHeight}:null;});
 check('helper pointerdown toggle is not undone by the follow-up click',dedup&&dedup.display!=='none'&&dedup.h>dedup.vh*0.8,dedup);
 check('no invalid URL failure at first import',!errors.some(e=>/Invalid URL|Failed to construct 'URL'/.test(e)),errors);
}catch(e){check('srcdoc path completed',false);console.error(e.stack);}
finally{if(browser)await browser.close();server.kill();}
const passed=checks.filter(c=>c.ok).length;console.log(`${passed}/${checks.length} assertions passed`);process.exitCode=passed===checks.length?0:1;
