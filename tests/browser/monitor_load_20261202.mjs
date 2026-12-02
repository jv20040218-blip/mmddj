import fs from 'node:fs/promises';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const here=path.dirname(fileURLToPath(import.meta.url));
const before=process.argv.includes('--before');
const source=await fs.readFile(path.resolve(here,'../../extensions/ark-performance-monitor/monitor.js'),'utf8');
const {chromium}=await import('file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs');
const server=http.createServer((req,res)=>{
  if(req.url==='/monitor.js'){res.setHeader('Content-Type','application/javascript');res.end(source);return;}
  if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(`<div id="extensions_settings2"></div><button id="test">预设</button>
  <script>window.callbacks={};window.PerformanceObserver=class {
    static supportedEntryTypes=['event','resource','long-animation-frame','longtask'];
    constructor(cb){this.cb=cb;}observe(opts){callbacks[opts.type]=entries=>this.cb({getEntries:()=>entries});}disconnect(){}
  };</script><script type="module">import{installPerformanceMonitor}from'/monitor.js';window.m=installPerformanceMonitor(window,{limit:1000});</script>`);return;}
  res.end('{}');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
let passed=0;
const check=(name,test)=>{assert.ok(test,name);console.log('PASS '+name);passed++;};
try{
 const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.m);
 const r=await page.evaluate(async()=>{
   const entry={name:'pointerenter',duration:80,startTime:100,processingStart:110,processingEnd:111,interactionId:0};
   const start=performance.now();
   callbacks.event(Array.from({length:30000},()=>({...entry})));
   const burstMs=performance.now()-start;
   callbacks.event([{...entry,startTime:300,duration:67552,processingStart:67500}]);
   callbacks.event(Array.from({length:100},()=>({...entry,name:'click',startTime:200})));
   callbacks.resource([{name:location.origin+'/api/chats/save?secret=NEVER_LOG',duration:1100,startTime:20,requestStart:1000,responseStart:0,responseEnd:1000000,initiatorType:'fetch'}]);
   callbacks.resource([{name:location.origin+'/api/chats/get',duration:2000,startTime:100,requestStart:120,responseStart:1120,responseEnd:2100,initiatorType:'fetch'}]);
   callbacks['long-animation-frame']([{duration:100,startTime:20,scripts:[{sourceURL:'',sourceCharPosition:42,invokerType:'event-listener',duration:80}]}]);
   await fetch('/api/chats/save?key=HIDE');await fetch('/api/chats/get');await fetch('/api/chats/PRIVATE_CHAT');
   await fetch('/api/chats/group/save');await fetch('/api/chats/group/PRIVATE_GROUP');
   const report=await m.exportReport();
   const repeat=await m.exportReport();
   return {report,repeat,burstMs,status:m.status()};
 });
 check('30,000 ordinary boundary events do not fill persistent records',!r.report.records.some(x=>x.kind==='event_timing'&&x.duration_ms===80&&x.event==='pointerenter'));
 check('67-second boundary delay remains visible',r.report.records.some(x=>x.kind==='event_timing'&&x.duration_ms===67552));
 check('100 identical event timings merge with occurrence count',r.report.records.filter(x=>x.kind==='event_timing'&&x.event==='click').length===1&&r.report.records.find(x=>x.kind==='event_timing'&&x.event==='click').count===100);
 check('save and get actions remain distinguishable',r.report.records.some(x=>x.path==='/api/chats/save')&&r.report.records.some(x=>x.path==='/api/chats/get'));
 check('group action survives safely',r.report.records.some(x=>x.path==='/api/chats/group/save'));
 check('chat names and secrets stay excluded',!['PRIVATE_CHAT','PRIVATE_GROUP','NEVER_LOG','HIDE'].some(x=>JSON.stringify(r.report).includes(x)));
 const invalid=r.report.records.find(x=>x.kind==='slow_resource'&&x.path==='/api/chats/save');
 check('aborted resource timings do not fabricate huge response duration',invalid?.response_ms===null&&invalid?.ttfb_ms===null&&invalid?.timing_valid===false);
 const valid=r.report.records.find(x=>x.kind==='slow_resource'&&x.path==='/api/chats/get');
 check('valid resource segments are preserved',valid?.response_ms===980&&valid?.ttfb_ms===1000);
 check('empty script URL is marked unknown with position',r.report.records.some(x=>x.scripts?.[0]?.path==='[unknown-script]'&&x.scripts[0].source_char_position===42));
 check('flushing twice does not duplicate rows',r.repeat.records.length===r.report.records.length);
 check('storage remains healthy',!r.status.storageError);
 const seed=await page.evaluate(async()=>{
   await m.flush();await m.stop();
   const db=await new Promise(resolve=>{const r=indexedDB.open('ark-performance-monitor-v1',1);r.onsuccess=()=>resolve(r.result);});
   await new Promise(resolve=>{const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
     for(let i=0;i<1200;i++)store.add({time:Date.now()-1200+i,kind:'old-row',session:'prior-session',seq:i});tx.oncomplete=resolve;});db.close();return true;
 });
 await page.reload();await page.waitForFunction(()=>window.m);
 const persisted=await page.evaluate(async()=>{await m.flush();return m.exportReport();});
 check('same database retains existing sessions',persisted.records.some(x=>x.session==='prior-session'));
 check('key-only retention enforces limit',persisted.records.length<=1000);
 const pressure=await page.evaluate(async()=>{
   for(let i=0;i<5000;i++)callbacks.event([{name:'click',duration:80,startTime:i,processingStart:i+2,processingEnd:i+3,interactionId:i+1}]);
   const a=m.status();const report=await m.exportReport();const b=m.status();await m.stop();return {a,b,report};
 });
 check('memory queue stays bounded during pressure',pressure.a.queued<=4000);
 check('overflow recorded and export drains chunks',pressure.a.dropped>0&&pressure.b.queued===0&&pressure.report.records.length<=1000);
 console.log(JSON.stringify({passed,burst_ms:r.burstMs,ordinary_boundary_records:0}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
