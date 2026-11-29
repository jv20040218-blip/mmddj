import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dir=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(dir,'../../..');
const pw=process.env.PLAYWRIGHT_CORE || 'C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core';
const {chromium}=await import('file://'+pw.replaceAll('\\','/')+'/index.mjs');
const server=spawn(process.execPath,[path.join(dir,'server.cjs')],{cwd:root,stdio:['ignore','pipe','inherit']});
let browser;
try {
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('server start timeout')),10000);
    server.stdout.on('data',data=>{
      const match=data.toString().match(/"port":(\d+)/);
      if(match){clearTimeout(timer);resolve(Number(match[1]));}
    });
  });
  browser=await chromium.launch({executablePath:process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  const page=await browser.newPage({viewport:{width:768,height:1024}});
  await page.goto('http://127.0.0.1:'+port+'/iframe-host.html');
  await page.waitForFunction(()=>!!document.querySelector('#ark-ui-root'),null,{timeout:30000});
  const child=page.frames().find(f=>f.url().includes('framed=1'));
  assert(child,'real child frame exists');
  await child.evaluate(()=>document.dispatchEvent(new CustomEvent('ark:system-toggle')));
  await page.waitForTimeout(150);
  const displayed=()=>page.evaluate(()=>getComputedStyle(document.querySelector('#ark-ui-root')).display!=='none');
  assert(await displayed(),'opens in parent document');
  const apps=await child.evaluate(()=>window.__vueApps.length);
  await page.waitForTimeout(4500);
  assert(await displayed(),'stays open across two health timer ticks');
  assert.equal(await child.evaluate(()=>window.__vueApps.length),apps,'healthy parent console was not remounted');
  assert.equal(await child.evaluate(()=>window.__ARK_CONSOLE_HEALTH__().roots),1,'health finds parent root');
  await page.locator('#ark-ui-root .ark-console-close').click();
  assert.equal(await displayed(),false,'close button responds');
  await child.evaluate(()=>document.dispatchEvent(new CustomEvent('ark:system-toggle')));
  await page.waitForTimeout(2200);
  assert(await displayed(),'reopens and stays open');
  await page.locator('#ark-ui-root .ark-console-close').click();
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('ark:system-toggle')));
  await page.waitForTimeout(150);
  assert(await displayed(),'host document console button opens child-owned console');
  console.log('8/8 assertions passed');
} finally {
  if(browser)await browser.close();
  server.kill();
}
