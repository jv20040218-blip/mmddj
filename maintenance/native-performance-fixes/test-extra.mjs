import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.dirname(fileURLToPath(import.meta.url)),before=process.argv.includes('--before');
const fixtures=JSON.parse(fs.readFileSync(path.join(root,'extra-fixtures.json'),'utf8'));
const group=fixtures[before?'before':'after']['group-chats.js'];
const rev=JSON.parse(fs.readFileSync(path.join(root,'fixtures.json'),'utf8')).after['ark-chat-revisions.js'];
const mod=await import('data:text/javascript;base64,'+Buffer.from(rev).toString('base64'));
const slice=(text,signature)=>{const a=text.indexOf(signature),b=text.indexOf('\n}\n',a)+3;assert(a>=0);return text.slice(a,b).replace('export async','async');};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let n=0;function check(name,ok){assert.ok(ok,name);console.log('PASS '+name);n++;}
let invalidateSave=false;let serverRev='r0',saves=0,popups=0,reloads=0;const payloads=[];
const groups=[{id:'g1',chat_id:'save-a',chats:[]}],chat=[{mes:'original'}];
mod.rememberChatRevision(mod.groupChatKey('save-a'),new Response('',{headers:{'X-Chat-Revision':serverRev}}));
const env={...mod,groups,chat,chat_metadata:{},getRequestHeaders:()=>({}),
 compressRequest:async r=>{await delay(10);if(invalidateSave){invalidateSave=false;mod.rememberChatRevision(mod.groupChatKey('save-a'),new Response('{}',{headers:{'X-Chat-Revision':'reloaded-r100'}}));}return r;},
 fetch:async(u,r)=>{await delay(5);if(new Headers(r.headers).get('X-Chat-Revision')!==serverRev)return new Response('{"error":"integrity"}',{status:400});
  saves++;serverRev='r'+saves;payloads.push(JSON.parse(r.body));return new Response('{}',{headers:{'X-Chat-Revision':serverRev}});},
 editGroup:async()=>{},toastr:{error(){}},Popup:{show:{input:async()=>{popups++;return '';}}},
 window:{location:{reload:()=>{reloads++;}}},console:{warn(){},error(){}},t:a=>a.join('')};
const save=Function(...Object.keys(env),slice(group,'async function saveGroupChat(')+';return saveGroupChat;')(...Object.values(env));
const result=await Promise.all([save('g1',false),save('g1',false)]);
check('concurrent actual group saves both succeed',result.every(Boolean)&&saves===2);
check('group saves do not trigger false integrity dialog or reload',popups===0&&reloads===0);
const queued=save('g1',false);groups[0].chat_id='another-chat';chat[0].mes='changed';await queued;
check('queued group save keeps captured destination and message snapshot',payloads.at(-1).id==='save-a'&&payloads.at(-1).chat[1].mes==='original');
groups[0].chat_id='save-a';invalidateSave=true;
check('reloaded group save cancels without rejection, dialog or reload',await save('g1',false)===false&&popups===0&&reloads===0);
check('all group save entry paths use shared revision queue',(group.match(/await saveWithRevision\(/g)||[]).length===3);
check('force path remains explicit and server protected',group.includes('force: force')&&group.includes("popupResult === 'OVERWRITE'"));
// Execute the actual extension entry twice while its dependencies are still loading.
const entry=fixtures[before?'before':'after']['copy-index.js'];
let handlers=[],created=0,prepared=0,loads=[];
const rootWindow={SillyTavern:{getContext:()=>({eventSource:{on:(name,fn)=>handlers.push(fn)},eventTypes:{CHAT_CHANGED:'change'}})}};
const document={readyState:'complete',getElementsByTagName:()=>[],createElement:()=>({}),head:{appendChild:el=>loads.push(el)}};
const sandbox={window:rootWindow,document,console:{info(){},warn(){}}};vm.createContext(sandbox);
vm.runInContext(entry,sandbox);const promise=rootWindow.__ARK_COPY_WORLDBOOK_READY__;
vm.runInContext(entry,sandbox);check('duplicate startup shares one readiness promise',promise===rootWindow.__ARK_COPY_WORLDBOOK_READY__);
rootWindow.__ARK_COPY_WORLDBOOK_FACTORY__={createCopyWorldbookPlugin:()=>{created++;return{onChatChanged(){}};}};
rootWindow.__ARK_CWB_NATIVE_HOST__={createNativeHost:()=>({chatId:()=> 'same-chat',prepare:async()=>{prepared++;}})};
rootWindow.__ARK_CWB_MANAGER__={createManager:()=>({})};rootWindow.__ARK_CWB_PANEL__={};
for(const script of loads)script.onload();await promise;await delay(0);
check('one dependency script and plugin instance across duplicate loaders',loads.length===1&&created===1);
check('chat switch listener is registered only once',handlers.length===1);
for(const handler of handlers)handler();await delay(0);
check('single chat switch prepares only once',prepared===2);
// Existing ready plugin must not be replaced on another invocation.
const existing=rootWindow.__ARK_COPY_WORLDBOOK__;vm.runInContext(entry,sandbox);
check('ready extension stays intact after repeated entry execution',rootWindow.__ARK_COPY_WORLDBOOK__===existing&&created===1);
const failedWindow={};const failedLoads=[];
const failedDoc={readyState:'complete',getElementsByTagName:()=>[],createElement:()=>({}),head:{appendChild:el=>failedLoads.push(el)}};
const failedBox={window:failedWindow,document:failedDoc,console:{warn(){},info(){}}};vm.createContext(failedBox);
vm.runInContext(entry,failedBox);const failedReady=failedWindow.__ARK_COPY_WORLDBOOK_READY__;
failedLoads[0].onerror();await failedReady;
check('failed dependency load clears startup guard for a later retry',failedWindow.__ARK_COPY_WORLDBOOK_READY__===null);
vm.runInContext(entry,failedBox);const retry=failedWindow.__ARK_COPY_WORLDBOOK_READY__;check('explicit reload after failure starts a new attempt',failedLoads.length===2);
failedLoads[1].onerror();await retry;
console.log(n+'/'+n+' extra regression checks passed');
