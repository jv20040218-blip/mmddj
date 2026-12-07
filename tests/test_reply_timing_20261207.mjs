import test from 'node:test';
import assert from 'node:assert/strict';
import {createReplyTiming,summarizeReply} from '../extensions/ark-performance-monitor/reply-timing.js';
const endpoint='/api/backends/chat-completions/generate';
function fixture(){
  let now=0;
  const root={performance:{now:()=>now,timeOrigin:1700000000000},document:{visibilityState:'visible'},
    location:{href:'http://tavern.test/',origin:'http://tavern.test'},
    localStorage:{getItem:()=>null},Response,ReadableStream,TransformStream,
    requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}};
  return {root,timing:createReplyTiming(root),at:n=>now=n};
}
test('summary identifies preparation/tail versus API chain and does not overclaim hidden or incomplete data',()=>{
  const row={start:0,end:10000,outcome:'complete',max_lag_ms:0,requests:[{start:3000,body_end:4000}]};
  assert.match(summarizeReply(row).verdict,/酒馆准备/);
  row.requests=[{start:100,body_end:9900,first_data:7000,headers:300}];
  assert.match(summarizeReply(row).verdict,/API／服务器转发／网络/);
  row.hidden=true;assert.match(summarizeReply(row).verdict,/后台/);
  row.hidden=false;row.overlap=true;assert.match(summarizeReply(row).verdict,/并发/);
  row.overlap=false;row.requests[0].body_end=undefined;
  assert.equal(summarizeReply(row).stages.finishing_ms,null);
  assert.match(summarizeReply(row).verdict,/不完整/);
  row.outcome='stopped';assert.match(summarizeReply(row).verdict,/停止/);
});
test('stream passes unchanged; headers, bytes, first text and completion remain distinct, without body retention',async()=>{
  const {timing,at}=fixture();timing.event('GENERATION_STARTED',['normal',{},false]);
  at(100);const ticket=timing.requestStarted(endpoint,{method:'POST',body:'SECRET_PROMPT'});
  let ctrl;const native=new Response(new ReadableStream({start(c){ctrl=c;}}),{headers:{'Content-Type':'text/event-stream','X-Keep':'yes'}});
  at(250);const response=timing.responseReceived(ticket,native);
  assert.equal(response.headers.get('X-Keep'),'yes');
  const reader=response.body.getReader();at(1000);ctrl.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
  const a=await reader.read();at(4000);ctrl.enqueue(new TextEncoder().encode('data: SECRET_REPLY\n\n'));
  const b=await reader.read();timing.event('STREAM_TOKEN_RECEIVED',['SECRET_REPLY']);
  at(6000);ctrl.close();await reader.read();at(6100);timing.event('GENERATION_ENDED');
  const report=await timing.exportReport(),row=report.records[0];
  assert.equal(new TextDecoder().decode(a.value)+new TextDecoder().decode(b.value),': heartbeat\n\ndata: SECRET_REPLY\n\n');
  assert.equal(row.stages.first_headers_ms,150);assert.equal(row.stages.first_data_ms,900);
  assert.equal(row.stages.first_content_ms,4000);assert.equal(row.stages.finishing_ms,100);
  assert.equal(row.requests[0].chunks,2);assert.ok(row.requests[0].bytes>0);
  assert.ok(!JSON.stringify(report).includes('SECRET_'));
  await timing.stop();
});
test('nonstream JSON remains readable and request-only plugin requests do not invent preparation',async()=>{
  const {timing,at}=fixture();at(100);const t=timing.requestStarted(endpoint,{method:'POST'});
  at(200);const r=timing.responseReceived(t,Response.json({answer:'unchanged'}));
  assert.deepEqual(await r.json(),{answer:'unchanged'});
  const row=(await timing.exportReport()).records[0];
  assert.equal(row.source,'request_only');assert.equal(row.stages.first_content_ms,null);
  // request-only starts at the request boundary; no real preparation sample exists.
  assert.equal(row.stages.preparation_ms,null);
  await timing.stop();
});
test('reader cancellation reaches upstream without a second consumer or hidden full-body download',async()=>{
  const {timing}=fixture();let cancel=0;
  const native=new Response(new ReadableStream({cancel(){cancel++;}}));
  const t=timing.requestStarted(endpoint,{method:'POST'}),r=timing.responseReceived(t,native);
  await r.body.cancel('user stop');await new Promise(r=>setTimeout(r,0));
  assert.equal(cancel,1);assert.equal((await timing.exportReport()).records[0].requests[0].failed,true);
  await timing.stop();
});
test('HTTP errors, rejected fetch and stream errors preserve errors instead of producing success',async()=>{
  const {timing}=fixture();timing.event('GENERATION_STARTED',['normal',{},false]);
  const t=timing.requestStarted(endpoint,{method:'POST'}),r=timing.responseReceived(t,new Response('oops',{status:503}));
  assert.equal(r.status,503);assert.equal(await r.text(),'oops');timing.event('GENERATION_ENDED');
  assert.match((await timing.exportReport()).records[0].verdict,/失败/);
  timing.event('GENERATION_STARTED',['normal',{},false]);const t2=timing.requestStarted(endpoint,{method:'POST'});
  timing.requestFailed(t2,{name:'AbortError'});assert.equal((await timing.exportReport()).records[0].outcome,'stopped');
  timing.event('GENERATION_STARTED',['normal',{},false]);const t3=timing.requestStarted(endpoint,{method:'POST'});
  const bad=timing.responseReceived(t3,new Response(new ReadableStream({start(c){c.error(Error('broken stream'));}})));
  await assert.rejects(bad.text(),/broken stream/);assert.equal((await timing.exportReport()).records[0].outcome,'failed');
  await timing.stop();
});

test('independent report stays bounded at 100 replies',async()=>{
  const {timing,at}=fixture();
  for(let i=0;i<110;i++){at(i*10);timing.event('GENERATION_STARTED',['normal',{},false]);at(i*10+1);timing.event('GENERATION_ENDED');}
  const rows=(await timing.exportReport()).records;
  assert.equal(rows.length,100);assert.equal(rows[0].start,1090);assert.equal(rows.at(-1).start,100);
  await timing.stop();
});
test('same-origin endpoint allowlist, dry runs, nested events and chat switch are separated',async()=>{
  const {timing,at,root}=fixture();
  assert.equal(timing.requestStarted('http://other.test'+endpoint,{method:'POST'}),null);
  assert.equal(timing.requestStarted('/api/chats/save',{method:'POST'}),null);
  timing.event('GENERATION_STARTED',['normal',{},true]);assert.equal(timing.status().running,false);
  timing.event('GENERATION_STARTED',['normal',{},false]);
  timing.event('GENERATION_STARTED',['quiet',{},false]);timing.event('GENERATION_ENDED');assert.equal(timing.status().running,true);
  at(100);root.document.visibilityState='hidden';timing.visibility();timing.event('CHAT_CHANGED');
  const row=(await timing.exportReport()).records[0];assert.equal(row.overlap,true);assert.equal(row.hidden,true);assert.equal(row.outcome,'interrupted');
  await timing.stop();
});
