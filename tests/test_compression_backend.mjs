import {createHandlers} from '../server-plugins/ark-memory-compression/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
function response(){return {code:200,status(n){this.code=n;return this;},json(x){this.data=x;return this;},sendStatus(n){this.code=n;return this;},once(){},off(){}};}
const cfg={url:'https://api.siliconflow.cn/v1/chat/completions',key:'fixture-private',model:'deepseek-ai/DeepSeek-V4.1-Flash'};
const req=()=>({user:{profile:{handle:'default-user'}},body:{model:'untrusted-model',messages:[{role:'system',content:'test'},{role:'user',content:'facts'}]}});
test('status exposes availability without credentials',()=>{const h=createHandlers({readConfig:()=>cfg}),r=response();h.status(req(),r);assert.deepEqual(r.data,{configured:true});assert(!JSON.stringify(r.data).includes(cfg.key));});
test('an unrelated user cannot use the stored credential',async()=>{let called=false;const h=createHandlers({readConfig:()=>{called=true;return cfg;}}),r=response();await h.compress({...req(),user:{profile:{handle:'someone-else'}}},r);assert.equal(r.code,403);assert(!called);});
test('model and endpoint are fixed by private server config',async()=>{let sent;const h=createHandlers({readConfig:()=>cfg,fetch:async(url,init)=>{sent={url,init};return{ok:true,json:async()=>({choices:[{message:{content:'{"groups":[]}'}}]})};}}),r=response();await h.compress(req(),r);assert.equal(r.code,200);assert.equal(JSON.parse(sent.init.body).model,cfg.model);assert.equal(sent.url,cfg.url);assert(!JSON.stringify(r.data).includes(cfg.key));});
test('provider errors return a generic error without response text or key',async()=>{const h=createHandlers({readConfig:()=>cfg,fetch:async()=>({ok:false,status:401})}),r=response();await h.compress(req(),r);assert.equal(r.code,502);assert(!JSON.stringify(r.data).includes(cfg.key));});
test('missing private configuration never falls back to a chat provider',async()=>{const h=createHandlers({readConfig:()=>{throw Error('private-path');}}),r=response();await h.compress(req(),r);assert.equal(r.code,503);assert(!JSON.stringify(r.data).includes('private-path'));});
test('invalid request data cannot invoke the supplier',async()=>{const h=createHandlers({readConfig:()=>cfg,fetch:async()=>{throw Error('must not call');}}),r=response();await h.compress({...req(),body:{messages:[]}},r);assert.equal(r.code,400);});
