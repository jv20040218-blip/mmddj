import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,'../../..');
const pw=process.env.PLAYWRIGHT_CORE||'C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core';
const {chromium}=await import('file://'+pw.replaceAll('\\','/')+'/index.mjs');
const server=spawn(process.execPath,[path.join(dir,'server.cjs')],{cwd:root,stdio:['ignore','pipe','inherit']});
let browser;const checks=[];
function check(name,value){checks.push({name,ok:!!value});console.log((value?'PASS ':'FAIL ')+name);}
try{
 const port=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('server timeout')),10000);server.stdout.on('data',b=>{const m=b.toString().match(/"port":(\d+)/);if(m){clearTimeout(t);resolve(Number(m[1]));}});});
 browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 const page=await browser.newPage({viewport:{width:768,height:1024},hasTouch:true,isMobile:true});
 await page.goto('http://127.0.0.1:'+port+'/iframe-host.html');
 await page.waitForFunction(()=>!!document.querySelector('#ark-ui-root'),null,{timeout:30000});
 const child=page.frames().find(f=>f.url().includes('framed=1'));
 const button=page.locator('.qr--button').filter({hasText:'📖 控制台开关'});
 const visible=()=>page.evaluate(()=>{const root=document.querySelector('#ark-ui-root');return !!root&&getComputedStyle(root).display!=='none';});
 check('real helper-style button exists in the parent',await button.count()===1);
 await button.click();await page.waitForTimeout(150);
 check('physical button opens console',await visible());
 await page.locator('.ark-console-close').click();await page.waitForTimeout(150);
 check('close button closes the opened console',!await visible());
 await child.evaluate(()=>window.__harness.dropHelperButtonCallbacks());
 await button.click();await page.waitForTimeout(150);
 check('physical button still opens after helper callbacks disappear',await visible());
 if(await visible())await page.locator('.ark-console-close').click();
 await button.click();await page.waitForTimeout(150);
 check('repeated button click works with no helper callback',await visible());
 const data=await page.evaluate(()=>{const c=window.__ARK_CONSOLE_CONTROL__;return c?{connected:c.isConnected(),open:c.isOpen()}:null;});
 check('controller reports actual connected and open state',data?.connected&&data?.open);
 await page.evaluate(()=>document.querySelector('#ark-ui-root').remove());
 await button.click();await page.waitForTimeout(350);
 check('physical click recovers a detached console',await visible());
 const count=await page.evaluate(()=>document.querySelectorAll('#ark-ui-root').length);
 check('recovery leaves one console',count===1);
 const pending=await browser.newPage({viewport:{width:768,height:1024}});
 await pending.goto('http://127.0.0.1:'+port+'/?bookPending=1');
 await pending.waitForFunction(()=>!!document.querySelector('#ark-ui-root'),null,{timeout:4000}).catch(()=>{});
 check('console mounts while worldbook initialization is pending',await pending.locator('#ark-ui-root').count()===1);
 await pending.locator('.qr--button').filter({hasText:'📖 控制台开关'}).click({timeout:1200}).catch(()=>{});
 await pending.waitForTimeout(150);
 check('saved helper button works before worldbook read completes',await pending.evaluate(()=>{const r=document.querySelector('#ark-ui-root');return !!r&&getComputedStyle(r).display!=='none';}));
}catch(e){check('button path completed',false);console.error(e.stack);}
finally{if(browser)await browser.close();server.kill();}
const passed=checks.filter(c=>c.ok).length;console.log(`${passed}/${checks.length} assertions passed`);process.exitCode=passed===checks.length?0:1;
