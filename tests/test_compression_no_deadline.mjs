import {createRequire} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const {createHandlers}=await import(pathToFileURL(root+'/server-plugins/ark-memory-compression/index.mjs'));
const F=createRequire(import.meta.url)(root+'/extensions/arknights-copy-worldbook/core/plugin.js');
test('a pending backend operation creates no deadline and completes when the supplier returns',async()=>{
 const original=global.setTimeout;let timers=0,resolveUpstream;
 global.setTimeout=(...args)=>{timers++;return original(...args);};
 const h=createHandlers({readConfig:()=>({url:'https://api.siliconflow.cn/v1/chat/completions',key:'test',model:'test'}),fetch:()=>new Promise(resolve=>{resolveUpstream=resolve;})});
 const response={code:200,status(n){this.code=n;return this;},json(data){this.data=data;return this;},once(){},off(){}};
 try{
  const task=h.compress({user:{profile:{handle:'default-user'}},body:{messages:[{role:'system',content:'instructions'},{role:'user',content:'facts'}]}},response);
  await Promise.resolve();assert.equal(timers,0);
  resolveUpstream({ok:true,json:async()=>({choices:[{message:{content:'{"groups":[]}'}}]})});
  await task;assert.equal(response.code,200);assert(response.data.choices);
 }finally{global.setTimeout=original;}
});
test('a pending browser compression creates no abort deadline',async()=>{
 const originalTimer=global.setTimeout,originalFetch=global.fetch;let timers=0,resolveResponse;
 global.setTimeout=(...args)=>{timers++;return originalTimer(...args);};
 global.fetch=(url,init)=>{assert.equal(init.signal,undefined);return new Promise(resolve=>{resolveResponse=resolve;});};
 try{
  const plugin=F.createCopyWorldbookPlugin(F.createMemoryHost());
  const task=plugin.compressIndependent({content:'profile',rows:[{key:'real-key',sections:{'经历':'事实'}}]},{backend:true});
  await Promise.resolve();assert.equal(timers,0);
  resolveResponse({ok:true,json:async()=>({choices:[{message:{content:'{"groups":[{"text":"精简事实","sources":["m1"]}]}'}}]})});
  const result=await task;assert.deepEqual(result.groups[0].sources,['real-key']);
 }finally{global.setTimeout=originalTimer;global.fetch=originalFetch;}
});
