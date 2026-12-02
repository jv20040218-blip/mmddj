import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import http from 'node:http';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),before=process.argv.includes('--before');
const fixtures=JSON.parse(await fs.readFile(path.join(here,'ui-fixtures.json'),'utf8'));
const source=fixtures[before?'before':'after']['script.js'];
const sliceFn=(s,signature)=>{const a=s.indexOf(signature);assert(a>=0);const b=s.indexOf('\n}\n',a)+3;return s.slice(a,b).replace('export async','async');};
const queueSource=fixtures.queue;
const {createCoalescedWriter}=await import('data:text/javascript;base64,'+Buffer.from(queueSource).toString('base64'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let n=0;const check=(name,ok)=>{assert.ok(ok,name);n++;console.log('PASS '+name);};
const env={createCoalescedWriter,settingsReady:true,saveSettingsDebounced(){},TempResponseLength:{isCustomized:()=>false},
 firstRun:false,accountStorage:{getState:()=>({})},currentVersion:'1.19',name1:'first',active_character:'card',active_group:null,user_avatar:'u',amount_gen:100,max_context:10000,main_api:'openai',
 getWorldInfoSettings:()=>({}),textgen_settings:{},swipes:true,horde_settings:{},power_user:{},extension_settings:{},tags:[],tag_map:{},nai_settings:{},kai_settings:{},oai_settings:{},background_settings:{},proxies:[],selected_proxy:null,
 getRequestHeaders:()=>({'Content-Type':'application/json'}),settings:{},event_types:{SETTINGS_UPDATED:'settings'},
 eventSource:{emit:async()=>{}},console:{warn(){},error(){}},toastr:{error(){}},t:a=>a.join('')};
let notifications=0;env.eventSource.emit=async()=>{notifications++;};
let sent=[],serverValue='',active=0,maximum=0;
env.compressRequest=async r=>{if(JSON.parse(r.body).username==='first')await delay(25);return r;};
env.fetch=async(u,r)=>{active++;maximum=Math.max(maximum,active);await delay(5);const p=JSON.parse(r.body);sent.push(p.username);serverValue=p.username;active--;return{ok:true};};
let prefix='';if(!before){const a=source.indexOf('const notifiedSettingsSnapshots =')>=0?source.indexOf('const notifiedSettingsSnapshots ='):source.indexOf('const persistSettingsSnapshot =');prefix=source.slice(a,source.indexOf('//MARK: saveSettings()',a));}
const saves=Function(...Object.keys(env),prefix+sliceFn(source,'export async function saveSettings(')+'\nreturn{save:saveSettings,setName:v=>{name1=v;},state:()=>settings};')(...Object.values(env));
const jobs=[saves.save()];for(let i=1;i<=20;i++){saves.setName('change-'+i);jobs.push(saves.save());}
await Promise.all(jobs);
check('slow old compression cannot overwrite newest settings',serverValue==='change-20');
check('21 overlapping settings changes use only first and latest pending request',sent.length===2&&sent[0]==='first'&&sent[1]==='change-20');
check('only one settings transport is active',maximum===1);
check('settings notifications match actual writes, not coalesced callers',notifications===sent.length);
check('in-memory settings agree with persisted snapshot',saves.state().username===serverValue);
let fail=true;const q=createCoalescedWriter(async x=>{if(fail)throw Error('offline');return x;});
await assert.rejects(q(1),/offline/);fail=false;check('failed settings write does not poison following writes',await q(2)===2);
const a=source.indexOf('    const chatScrollHandler = function () {');
const start=before?a:source.lastIndexOf('    let chatScrollFrame',a);
const end=source.indexOf("    chatElementScroll.addEventListener('scroll'",a);
let callbacks=[],reads=0,top=500;const metrics={get scrollHeight(){reads++;return 1000;},get clientHeight(){reads++;return 500;},get scrollTop(){reads++;return top;}};
const mode={waifuMode:false};
const scroll=Function('chatElementScroll','power_user','requestAnimationFrame','let scrollLock=false;'+source.slice(start,end)+';return{handle:chatScrollHandler,state:()=>scrollLock};')(metrics,mode,fn=>{callbacks.push(fn);return callbacks.length-1;});
for(let i=0;i<100;i++)scroll.handle();
check('scroll burst does not synchronously force layout',reads===0);
check('100 scroll events share one frame even when frame ID is zero',callbacks.length===1);
callbacks.shift()();check('one batch reads geometry once',reads===3&&!scroll.state());
top=100;scroll.handle();check('manual scrolling locks streaming autoscroll immediately',scroll.state());callbacks.shift()();check('scrolling up keeps autoscroll paused',scroll.state());
top=500;scroll.handle();callbacks.shift()();check('returning to bottom resumes autoscroll',!scroll.state());
mode.waifuMode=true;const oldReads=reads;scroll.handle();check('waifu mode remains locked without measuring',scroll.state()&&reads===oldReads);
const oldUtils=fixtures.before['utils.js'],newUtils=fixtures.after['utils.js'];
const selected=before?oldUtils:newUtils;
const html='<!doctype html><style>#chat{height:600px;overflow:auto;width:600px}.mes{padding:12px;border:1px solid}textarea{display:block;width:350px;box-sizing:border-box}</style><div id="chat"></div><section id="drawer"></section>';
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(()=>{
  const chat=document.querySelector('#chat');chat.innerHTML=Array.from({length:400},(_,i)=>'<div class="mes">'+i+' '+('正文 '.repeat(100))+'</div>').join('');
  const drawer=document.querySelector('#drawer');for(let i=0;i<40;i++){const e=document.createElement('textarea');e.value='这是需要自动适配高度的预设内容。'.repeat(i+2);drawer.append(e);}
  window.$=element=>{const nodes=Array.isArray(element)?element:[element];return{toArray:()=>nodes,css:(k,v)=>{for(const el of nodes)el.style[k]=v;},prop:k=>nodes[0][k]};};
 });
 const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');
 const runLayout=async(src,batched)=>{
   await page.evaluate(()=>{for(const e of document.querySelectorAll('textarea'))e.style.height='100px';document.body.offsetHeight;});
   const first=(await cdp.send('Performance.getMetrics')).metrics.find(x=>x.name==='LayoutCount').value;
   const heights=await page.evaluate(async({fn,batched})=>{
      const reset=Function(fn+';return resetScrollHeight;')();const nodes=[...document.querySelectorAll('textarea')];
      if(batched)await reset(nodes);else for(const node of nodes)await reset(node);
      return nodes.map(e=>({height:parseFloat(e.style.height),scroll:e.scrollHeight}));
   },{fn:sliceFn(src,'export async function resetScrollHeight('),batched});
   const last=(await cdp.send('Performance.getMetrics')).metrics.find(x=>x.name==='LayoutCount').value;
   return {layouts:last-first,heights};
 };
 const original=await runLayout(oldUtils,false),fixed=await runLayout(selected,!before);
 check('drawer autosizing performs fewer layouts',fixed.layouts<original.layouts/2);
 check('all textarea heights match original autosizing',fixed.heights.every((e,i)=>e.height===original.heights[i].height));
 const sizes=await page.evaluate(async fn=>{const reset=Function(fn+';return resetScrollHeight;')();const e=document.querySelector('textarea');await reset(e);await reset([]);return e.style.height;},sliceFn(selected,'export async function resetScrollHeight('));
 check('single textarea and empty collections remain supported',Boolean(sizes));
 console.log(JSON.stringify({checks:n,original_layouts:original.layouts,fixed_layouts:fixed.layouts,model_calls:0}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
