import test from 'node:test';
import assert from 'node:assert/strict';
import {compactTokenCache,loadBoundedTokenCache} from '../maintenance/native-performance-fixes/ark-token-cache.mjs';
import {endpointTiming} from '../maintenance/native-performance-fixes/endpoint-timing.mjs';
import fs from 'node:fs';
test('large numeric count cache is bounded without mutating caller objects',()=>{
    const cache=Object.fromEntries(Array.from({length:120},(_,i)=>['chat'+i,Object.fromEntries(Array.from({length:3000},(_,j)=>['hash'+j,j]))]));
    const bounded=compactTokenCache(cache);
    assert.equal(Object.values(bounded).reduce((n,v)=>n+Object.keys(v).length,0),20000);
    assert(Object.values(bounded).every(v=>Object.keys(v).length<=2000));
    assert.equal(bounded.chat119.hash2999,2999);
    assert.equal(Object.keys(cache.chat119).length,3000);
});
test('fallback cache accepts finite counts only and preserves special own keys',async()=>{
    const cache=JSON.parse('{"__proto__":{"a":2,"b":"secret"},"chat":{"nan":null,"ok":4}}');
    const result=await loadBoundedTokenCache({getItem:async()=>cache},null);
    assert.equal(result.__proto__.a,2);assert.equal(result.chat.ok,4);assert(!('b' in result.__proto__));
    assert(!('nan' in result.chat));assert.equal({}.a,undefined);
});
test('endpoint timing keeps writeHead arguments, receiver and return value',async()=>{
    let called=0;const headers={};
    const response={headersSent:false,setHeader:(k,v)=>headers[k]=v,writeHead(...args){assert.equal(this,response);assert.deepEqual(args,[409,{'Content-Type':'application/json'}]);called++;return response;}};
    endpointTiming({},response,()=>called++);
    await new Promise(r=>setTimeout(r,5));
    assert.equal(response.writeHead(409,{'Content-Type':'application/json'}),response);
    assert.match(headers['Server-Timing'],/^ark_endpoint;dur=[0-9.]+$/);assert.equal(called,2);
});
test('save classification retains revision and integrity rejection before any write',async()=>{
    let source=fs.readFileSync(new URL('../maintenance/native-save-guard/src/endpoints/chats.js',import.meta.url),'utf8');
    const patch=JSON.parse(fs.readFileSync(new URL('../maintenance/native-performance-fixes/remaining-20261204.json',import.meta.url),'utf8'))['src/endpoints/chats.js'];
    for(const part of patch.chunks) if(source.includes(part.old)) source=source.replace(part.old,part.new);
    const start=source.indexOf('export async function trySaveChat('),end=source.indexOf("router.post('/save'",start);
    const body=source.slice(start,end).replace('export async','async');
    assert.equal((body.match(/arkSaveReason/g)||[]).length,2);
    class IntegrityMismatchError extends Error {}
    async function scenario(revisions,integrity){
        let writes=0;
        const env={IntegrityMismatchError,queueChatSave:(_,action)=>action(),chatFileRevision:()=>revisions.shift()||'r1',checkIntegrity:true,checkChatIntegrity:async()=>integrity,
          fs:{statSync:()=>null},tryWriteFileSync:()=>writes++,getBackupFunction:()=>()=>{},EmptyChatOverwriteError:Error};
        const fn=new Function(...Object.keys(env),body+';return trySaveChat;')(...Object.values(env));
        let error;try{await fn([{}, {mes:'preserve'}],'fixture',false,'user','card',null,'r0');}catch(e){error=e;}
        return{writes,error};
    }
    const stale=await scenario(['r1'],true);assert.equal(stale.error.arkSaveReason,'revision_conflict');assert.equal(stale.writes,0);
    const changed=await scenario(['r0','r1'],true);assert.equal(changed.error.arkSaveReason,'revision_conflict');assert.equal(changed.writes,0);
    const invalid=await scenario(['r0'],false);assert(invalid.error instanceof IntegrityMismatchError);assert.equal(invalid.writes,0);
    const valid=await scenario(['r0','r0','r1'],true);assert.equal(valid.error,undefined);assert.equal(valid.writes,1);
});
