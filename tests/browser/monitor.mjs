import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const {chromium}=await import('file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs');
const server=spawn(process.execPath,[path.join(ROOT,'tests/browser/p0/server.cjs')],{stdio:['ignore','pipe','pipe']});
const port=await new Promise((resolve,reject)=>{let out='';server.stdout.on('data',b=>{out+=b;const m=out.match(/"port":(\d+)/);if(m)resolve(Number(m[1]));});setTimeout(()=>reject(Error('server_timeout')),10000);});
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const page=await browser.newPage();
let passed=0;
function check(name,ok){if(!ok)throw Error(name);passed++;console.log('PASS '+name);}
try {
 await page.goto('http://127.0.0.1:'+port+'/tests/browser/monitor.html');
 await page.waitForFunction(()=>window.monitorReady);
 const result=await page.evaluate(async()=>{
   const m=window.__ARK_PERFORMANCE_MONITOR__;
   document.querySelector('button#api-settings').click();
   document.querySelector('input').dispatchEvent(new Event('input',{bubbles:true}));
   const response=await fetch('/manifest.json?secret=sk-DO_NOT_LOG',{headers:{'X-Secret':'PRIVATE_HEADER'}});
   const body=await response.text();
   const until=performance.now()+160;while(performance.now()<until){}
   await new Promise(r=>setTimeout(r,1400));
   const xhr=await new Promise(resolve=>{const x=new XMLHttpRequest();x.open('GET','/release.json?private=HIDE_QUERY');x.onload=()=>resolve(x.status);x.send();});
   const installedTwice=(window.installAgain()===m);
   const report=await m.exportReport();
   return{body,report,xhr,installedTwice,status:m.status()};
 });
 check('existing fetch response body remains usable',result.body.includes('display_name'));
 check('XHR behavior preserved',result.xhr===200);
 check('one monitor instance per page',result.installedTwice);
 check('interaction and rendering opportunity recorded',result.report.records.some(r=>r.kind==='interaction')&&result.report.records.some(r=>r.kind==='next_paint_opportunity'));
 check('network start/end timing recorded',result.report.records.some(r=>r.kind==='request_start')&&result.report.records.some(r=>r.kind==='request_end'));
 check('main-thread blocking recorded',result.report.records.some(r=>r.kind==='longtask'||r.kind==='long_animation_frame'));
 const json=JSON.stringify(result.report);
 check('no query, request header, typed text or chat text in log',!['DO_NOT_LOG','PRIVATE_HEADER','HIDE_QUERY','PRIVATE_TYPED_TEXT','PRIVATE_CHAT_TEXT'].some(s=>json.includes(s)));
 check('IDB storage healthy',!result.status.storageError);
 check('typing timing is recorded without typed content',result.report.records.some(r=>r.kind==='interaction'&&r.event==='input'));
 await page.evaluate(async()=>{await import('/extensions/ark-performance-monitor/index.js');});
 check('automatic extension entry keeps a single monitor',await page.evaluate(()=>window.installAgain()===window.__ARK_PERFORMANCE_MONITOR__));
 await page.locator('#ark-performance-settings summary').click();
 const downloaded=page.waitForEvent('download');
 await page.getByRole('button',{name:'导出监测记录',exact:true}).click();
 const file=await downloaded;
 check('settings export produces a downloadable JSON',file.suggestedFilename().endsWith('.json'));
 await file.cancel();

 const frame=await page.evaluate(async()=>{
   const f=document.createElement('iframe');
   f.srcdoc='<button id="frame-action">剧情</button>';
   document.body.appendChild(f);
   await new Promise(r=>f.onload=r);
   f.contentDocument.querySelector('button').click();
   await f.contentWindow.fetch('/manifest.json?secret=HIDE_FRAME_QUERY');
   await new Promise(r=>setTimeout(r,80));
   const report=await window.__ARK_PERFORMANCE_MONITOR__.exportReport();
   f.remove();return report;
 });
 check('same-origin script frame requests recorded',frame.records.some(r=>r.transport==='fetch_frame'));
 check('frame click recorded without its content',frame.records.some(r=>r.kind==='interaction'&&r.document_scope==='same_origin_frame'));
 check('frame queries excluded',!JSON.stringify(frame).includes('HIDE_FRAME_QUERY'));

 const first=result.report.session;
 await page.reload();await page.waitForFunction(()=>window.monitorReady);
 const persistence=await page.evaluate(async()=>{
   const m=window.__ARK_PERFORMANCE_MONITOR__, report=await m.exportReport();
   const restoredFetch=window.originalFetch, disabled=m.setEnabled(false).enabled;
   const before=m.status().queued;
   await fetch('/manifest.json'); document.querySelector('#api-settings').click();
   const unchanged=m.status().queued===before;
   m.setEnabled(true);
   await m.stop();
   return{report,disabled,unchanged,restored:window.fetch===restoredFetch};
 });
 check('records survive page reload',persistence.report.records.some(r=>r.session===first));
 check('pause stops recording',persistence.disabled===false&&persistence.unchanged);
 check('stop restores fetch',persistence.restored);
 await page.reload();await page.waitForFunction(()=>window.monitorReady);
 const retention=await page.evaluate(async()=>{
   const m=window.__ARK_PERFORMANCE_MONITOR__;
   await m.flush();
   const db=await new Promise(resolve=>{const r=indexedDB.open('ark-performance-monitor-v1',1);r.onsuccess=()=>resolve(r.result);});
   await new Promise(resolve=>{const tx=db.transaction('records','readwrite'),s=tx.objectStore('records');for(let i=0;i<1100;i++)s.add({time:Date.now()-i,kind:'fixture',session:'retention',seq:i});tx.oncomplete=resolve;});
   await m.stop();
   const {installPerformanceMonitor}=await import('/extensions/ark-performance-monitor/monitor.js');
   const resumed=installPerformanceMonitor(window,{limit:1000});
   document.querySelector('#api-settings').click();await resumed.flush();
   const n=await new Promise(resolve=>{const req=db.transaction('records').objectStore('records').count();req.onsuccess=()=>resolve(req.result);});
   db.close();await resumed.stop();return n;
 });
 check('retention is bounded',retention<=1000);
 console.log(passed+'/'+passed+' assertions passed');
} finally {await browser.close();server.kill();}

