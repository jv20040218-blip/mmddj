import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.dirname(fileURLToPath(import.meta.url));
const fixtures=JSON.parse(fs.readFileSync(path.join(root,'fixtures.json'),'utf8'));
const read=n=>fixtures[process.argv.includes('--before')?'before':'after'][n];
const mod=await import('data:text/javascript;base64,'+Buffer.from(read('ark-chat-revisions.js')).toString('base64'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let checks=0;function check(name,fn){fn();checks++;console.log('PASS '+name);}
function actualSave() {
 const source=read('script.js');
 const start=source.indexOf('export async function saveChat('),end=source.indexOf('\n}\n',start)+3;
 const text=source.slice(start,end).replace('export async','async');
 let revision='r0',successful=0,dialogs=0,reloads=0;
 const characters=[{avatar:'card.png',name:'Ark',chat:'save-a'}];
 const key=mod.characterChatKey('card.png','save-a');
 mod.rememberChatRevision(key,new Response('',{headers:{'X-Chat-Revision':revision}}));
 const env={...mod,chatLoadBlocked:false,selected_group:null,characters,this_chid:0,chat_metadata:{},chat:[{mes:'existing message'}],
 name2:'Ark',neutralCharacterName:'neutral',getRequestHeaders:()=>({'Content-Type':'application/json'}),
 compressRequest:async request=>{await delay(10);return request;},
 fetch:async (url,request)=>{
   await delay(5);
   if(new Headers(request.headers).get('X-Chat-Revision')!==revision)return new Response(JSON.stringify({error:'integrity'}),{status:400});
   successful++;revision='r'+successful;return new Response('{"ok":true}',{headers:{'X-Chat-Revision':revision}});
 },
 Popup:{show:{input:async()=>{dialogs++;return '';}}},window:{location:{reload(){reloads++;}}},
 t:parts=>parts.join(''),toastr:{error(){}},console:{warn(){},error(){},trace(){}}
 };
 const save=Function(...Object.keys(env),text+'\nreturn saveChat;')(...Object.values(env));
 return{save,state:()=>({successful,dialogs,reloads})};
}
const f=actualSave();
const saved=await Promise.all([f.save(),f.save()]);
check('two concurrent calls through actual saveChat both succeed',()=>assert.deepEqual(saved,[true,true]));
check('same-tab race no longer triggers integrity reload',()=>assert.deepEqual(f.state(),{successful:2,dialogs:0,reloads:0}));
assert.equal(typeof mod.saveWithRevision,'function');
let builds=0;
await assert.rejects(mod.saveWithRevision('build-fail',()=>{throw Error('compress failed');},()=>{}),/compress failed/);
await mod.saveWithRevision('build-fail',async()=>({}),async()=>{builds++;return new Response('');});
check('failed request construction does not block later saves',()=>assert.equal(builds,1));
const stale=await mod.saveWithRevision('external-conflict',async()=>({}),async req=>new Response('{}',{status:new Headers(req.headers).get('X-Chat-Revision')==='r99'?200:400}));
check('unknown external revision remains rejected',()=>assert.equal(stale.status,400));
const tokenSource=read('tokenizers.js');
const start=tokenSource.indexOf('export async function countTokensOpenAIAsync('),end=tokenSource.indexOf('\n/**',start);
let model='gpt-test',cache={},requests=0,fail=false;
const getCount=Function('getTokenizerModel','getTokenCacheObject','getStringHash','jQuery','countGemmaWorkerTokens',
 'const openaiCountRequests=new WeakMap();\n'+tokenSource.slice(start,end).replace('export async','async')+'\nreturn countTokensOpenAIAsync;')(
 ()=>model,()=>cache,s=>s,
 {ajax:async()=>{requests++;await delay(15);if(fail)throw Error('network failure');return {token_count:12};}},
 async()=>null);
const counts=await Promise.all(Array.from({length:50},()=>getCount({content:'same text'})));
check('50 identical concurrent counts use one request',()=>assert.equal(requests,1));
check('all callers keep original full=false result',()=>assert(counts.every(n=>n===10)));
await getCount({content:'same text'},true);
check('completed cached values reused',()=>assert.equal(requests,1));
cache={};await getCount({content:'same text'});
check('different chat cache counts independently',()=>assert.equal(requests,2));
model='claude';const claude=await getCount({content:'same text'});
check('model switch preserves claude full-token semantics',()=>assert.equal(claude,12));
fail=true;await assert.rejects(getCount({content:'retry text'}));
fail=false;const retry=await getCount({content:'retry text'});
check('failed count can be retried without poisoned pending cache',()=>assert.equal(retry,12));
console.log(checks+'/'+checks+' native regressions passed');

