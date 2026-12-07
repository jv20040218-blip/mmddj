import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const server=http.createServer(async(req,res)=>{
 if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<html><body></body></html>');return;}
 if(req.url==='/save'){res.setHeader('Server-Timing','ark_endpoint;dur=3.25');res.setHeader('X-Ark-Save-Result','revision_conflict');res.statusCode=400;res.end('{}');return;}
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=['/monitor.js','/reply-timing.js'].includes(pathname)?'extensions/ark-performance-monitor/'+pathname.slice(1):'maintenance/native-performance-fixes/'+pathname.slice(1);
 try{res.setHeader('Content-Type','application/javascript');res.end(await fs.readFile(path.join(root,file)));}catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(async()=>{
  const {loadBoundedTokenCache}=await import('/ark-token-cache.mjs');
  const {installPerformanceMonitor}=await import('/monitor.js');const m=installPerformanceMonitor(window);
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('SillyTavern_ChatCompletions');r.onupgradeneeded=()=>r.result.createObjectStore('keyvaluepairs');r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
  const cache=Object.fromEntries(Array.from({length:40},(_,i)=>['chat'+i,Object.fromEntries(Array.from({length:3000},(_,j)=>['hash'+j,j]))]));
  await new Promise((resolve,reject)=>{const tx=db.transaction('keyvaluepairs','readwrite');tx.objectStore('keyvaluepairs').put(cache,'tokenCache');tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  const loaded=await loadBoundedTokenCache({ready:async()=>{},config:()=>({name:'SillyTavern_ChatCompletions',storeName:'keyvaluepairs'}),getItem:()=>{throw Error('main-thread cache read');}});
  const secret='PRIVATE_BODY_NEVER_STORE';await fetch('/save',{method:'POST',body:secret});
  const report=await m.exportReport();await m.stop();
  return{version:m.version,counts:Object.values(loaded).reduce((n,c)=>n+Object.keys(c).length,0),last:loaded.chat39.hash2999,
   start:report.records.find(e=>e.kind==='request_start'&&e.path==='/save'),end:report.records.find(e=>e.kind==='request_end'&&e.path==='/save'),secretLeaked:JSON.stringify(report).includes(secret)};
 });
 assert.equal(result.version,'1.0.4');assert.equal(result.counts,20000);assert.equal(result.last,2999);
 assert.equal(result.start.body_chars,'PRIVATE_BODY_NEVER_STORE'.length);assert.equal(result.end.endpoint_ms,3.25);
 assert.equal(result.end.save_result,'revision_conflict');assert.equal(result.secretLeaked,false);
 console.log(JSON.stringify({worker_entries_before:120000,worker_entries_returned:result.counts,main_thread_read:false,monitor_metadata_checks:4,secret_leaked:false}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
