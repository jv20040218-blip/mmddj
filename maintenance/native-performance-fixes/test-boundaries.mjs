import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const here=path.dirname(fileURLToPath(import.meta.url));
const fixtures=JSON.parse(fs.readFileSync(path.join(here,'review-fixtures.json'),'utf8'));
const fixture=fixtures[process.argv.includes('--before')?'before':'after'];
const source=fixture['ark-chat-revisions.js'];
const mod=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const response=value=>new Response('{}',{headers:{'X-Chat-Revision':value}});
const tests=[];let n=0,failed=0;
const test=(name,fn)=>tests.push([name,fn]);
test('reload while compressing cannot attach a new revision to stale content',async()=>{
 const key='reload-during-compress',gate=deferred(),started=deferred();let sends=0;
 mod.rememberChatRevision(key,response('r0'));
 const job=mod.saveWithRevision(key,async()=>{started.resolve();await gate.promise;return{headers:{}};},async r=>{sends++;return response('saved-stale');});
 const settled=job.then(()=>false,e=>e.code==='CHAT_SAVE_SUPERSEDED');
 await started.promise;mod.rememberChatRevision(key,response('external-r1'));gate.resolve();
 assert.equal(await settled,true);assert.equal(sends,0);
});
test('queued snapshot is invalidated even if reloaded content has the same server revision',async()=>{
 const key='same-revision-reload',gate=deferred(),started=deferred();let sends=0;
 mod.rememberChatRevision(key,response('r0'));
 const first=mod.saveWithRevision(key,async()=>{started.resolve();await gate.promise;return{headers:{}};},async()=>{sends++;return response('r1');});
 const second=mod.saveWithRevision(key,async()=>({headers:{}}),async()=>{sends++;return response('r2');});
 const settled=Promise.allSettled([first,second]);await started.promise;
 mod.rememberChatRevision(key,response('r0'));gate.resolve();
 const results=await settled;assert(results.every(x=>x.status==='rejected'&&x.reason.code==='CHAT_SAVE_SUPERSEDED'));assert.equal(sends,0);
});
test('late save response cannot replace the revision from a newer read',async()=>{
 const key='late-response',gate=deferred(),sent=deferred();mod.rememberChatRevision(key,response('r0'));
 const job=mod.saveWithRevision(key,async()=>({}),async()=>{sent.resolve();await gate.promise;return response('old-save-r1');});
 await sent.promise;mod.rememberChatRevision(key,response('new-read-r2'));gate.resolve();await job;
 assert.equal(new Headers(mod.revisionHeaders(key,{})).get('X-Chat-Revision'),'new-read-r2');
});
test('successive queued saves still advance through their own revisions',async()=>{
 const key='normal-queue';mod.rememberChatRevision(key,response('r0'));const sent=[];
 await Promise.all([0,1,2].map(i=>mod.saveWithRevision(key,async()=>({}),async r=>{sent.push(new Headers(r.headers).get('X-Chat-Revision'));return response('r'+(i+1));})));
 assert.deepEqual(sent,['r0','r1','r2']);
});
test('other chat keys are not blocked by one chat compressing',async()=>{
 const gate=deferred();const a=mod.saveWithRevision('chat-a',async()=>{await gate.promise;return{};},async()=>response('a1'));
 let b=false;await mod.saveWithRevision('chat-b',async()=>({}),async()=>{b=true;return response('b1');});assert(b);gate.resolve();await a;
});
test('latest snapshot settings object matches bytes actually saved',async()=>{
 const script=fixture['script.js'];
 const a=script.indexOf('const persistSettingsSnapshot ='),b=script.length;
 const scriptQueue=fixtures.queue;
 const {createCoalescedWriter}=await import('data:text/javascript;base64,'+Buffer.from(scriptQueue).toString('base64'));
 const gate=deferred(),began=deferred();let sent;
 const persist=Function('createCoalescedWriter','compressRequest','getRequestHeaders','fetch',script.slice(a,b)+';return persistSettingsSnapshot;')(
 createCoalescedWriter,async r=>{began.resolve();await gate.promise;return r;},()=>({}),async(u,r)=>{sent=JSON.parse(r.body);return{ok:true};});
 const payload={extension_settings:{style:'before'}};const job=persist({payload,body:JSON.stringify(payload)});await began.promise;payload.extension_settings.style='unsaved-new-value';gate.resolve();
 const saved=await job;assert.deepEqual(saved,sent);assert.equal(saved.extension_settings.style,'before');
});
test('failed read does not invalidate an existing save',async()=>{
 const key='failed-read',gate=deferred(),started=deferred();mod.rememberChatRevision(key,response('r0'));
 let sent=false;const job=mod.saveWithRevision(key,async()=>{started.resolve();await gate.promise;return{};},async()=>{sent=true;return response('r1');});
 await started.promise;mod.rememberChatRevision(key,new Response('{}',{status:500}));gate.resolve();await job;assert(sent);
});
test('fresh save after cancellation can proceed with the new read version',async()=>{
 const key='recover-cancelled',gate=deferred(),started=deferred();mod.rememberChatRevision(key,response('r0'));
 const pending=mod.saveWithRevision(key,async()=>{started.resolve();await gate.promise;return{};},async()=>response('unused'));
 const rejected=pending.then(()=>false,e=>e.code==='CHAT_SAVE_SUPERSEDED');await started.promise;mod.rememberChatRevision(key,response('loaded-r2'));gate.resolve();assert(await rejected);
 let header;await mod.saveWithRevision(key,async()=>({}),async request=>{header=new Headers(request.headers).get('X-Chat-Revision');return response('r3');});assert.equal(header,'loaded-r2');
});
for(const[name,fn]of tests){try{await fn();n++;console.log('PASS '+name);}catch(e){failed++;console.log('FAIL '+name+' '+e.message.slice(0,150));}}
console.log(JSON.stringify({passed:n,failed}));if(failed)process.exitCode=1;
