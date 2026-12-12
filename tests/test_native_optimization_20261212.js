'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {referenceContext,projectReference,NATIVE_STYLE}=require('../maintenance/runtime-src/adapter/rules');
const {limitCurrentStatus}=require('../maintenance/runtime-src/adapter/protocol');
const {loadRuntime}=require('../maintenance/runtime-src/ui/loader');
const {buildIndexes}=require('../maintenance/runtime-src/core/data');
const {entries}=require('../data/base_worldbook.json');
const apply=(id,text,active=false,injected=false)=>projectReference(entries[id],referenceContext([{mes:text}],active,injected));
test('free status preserves time, next action, long uncut memories and control blocks',()=>{
 const memo='未承诺出任顾问，仍需核对文书。'.repeat(5),block='<ark_turn>{"v":2}</ark_turn>';
 const raw='正文。\n> **当前情况**｜自由探索｜已知时间：1077年9月｜当前事件：'+'等候😃'.repeat(90)+'｜下一步：核对担保书｜好感｜真希：14/100｜角色记忆｜真希：'+memo+'\n'+block;
 const out=limitCurrentStatus(raw),line=out.split('\n')[1];
 assert(Array.from(line).length<=100);assert.match(line,/已知时间：1077年9月/);assert.match(line,/下一步：核对担保书$/);assert(out.includes(memo)&&out.includes(block));
 assert.equal(limitCurrentStatus(out),out);assert(!/[\uD800-\uDFFF]/u.test(line));
});
test('only known unchanged reference entries may be projected and never written to source',()=>{
 const before=JSON.stringify(entries);
 assert(apply(93,'谈判').content.includes(NATIVE_STYLE));assert(!apply(93,'谈判').content.includes('扩写了用户'));
 assert(apply(1012,'自由').content.includes('100字')); assert.equal(apply(1012,'剧情',true,true).disable,true);
 assert(apply(1012,'剧情',true,false).content.includes('base_revision'));
 const custom={...entries[93],content:entries[93].content+'我的设定'};assert.equal(projectReference(custom,{text:'谈判'}),custom);
 const disabled={...entries[877],disable:true};assert.equal(projectReference(disabled,{text:'维多利亚'}),disabled);
 assert.equal(JSON.stringify(entries),before);
});
test('geography follows the current area, keeps destinations and has a full fallback',()=>{
 const row=apply(877,'从维多利亚去莱塔尼亚').content;
 assert(row.includes('维多利亚：')&&row.includes('莱塔尼亚：')&&!row.includes('乌萨斯：'));
 for(const text of ['没有地名','泰拉各国地图',''])assert.equal(apply(877,text).content,entries[877].content);
 assert.equal(apply(466,'商量购买乐器时的价格').content,entries[466].content);
 assert.equal(apply(466,'只是坐在花房里喝茶').disable,true);
 assert.equal(apply(748,'他们已经坐上前往莱塔尼亚的运载车').disable,false);
 assert.equal(apply(601,'<wave_plan>战斗</wave_plan>花房里商谈文书').disable,true);
});
test('flow of unchanged built-in constant entries in an isolated flower room',()=>{
 const rows=Object.values(entries).filter(e=>e.constant&&!e.disable);
 const sum=es=>es.reduce((n,e)=>n+e.content.length,0);
 const before=sum(rows),after=sum(rows.map(e=>apply(e.uid,'我想在维多利亚合法居住。')));
 console.log(JSON.stringify({constantEntries:rows.length,before,after}));assert(after<before*0.7);
});
test('summary index is lazy and isolated from player data',()=>{
 let reads=0;const row={scene_id:'s',node_id:'n',summary:'内容'};
 const idx=buildIndexes({player_summaries:{routes:[{route_id:'r',get entries(){reads++;return [row];}}]}});
 assert.equal(reads,0);const key=JSON.stringify(['r','s','n']);assert.equal(idx.playerSummaryByScene.get(key),row);
 assert.strictEqual(idx.playerSummaryByScene,idx.playerSummaryByScene);assert.equal(reads,1);
});
test('one parse per immutable version, parallel starts are coalesced, failures can retry',async()=>{
 const saved=global.parent;global.parent={document:{},location:{href:'https://fixture.invalid/'}};
 try{
 let calls=0;
 const options=(version,fail=false)=>({config:{packed:{url:'/data.bin',version}},fetchImpl:async()=>{calls++;
 if(fail)throw Error('offline');return new Response(zlib.gzipSync(JSON.stringify({data_version:version,corpus:{nodes:[{}]}})));}});
 const [a,b]=await Promise.all([loadRuntime(options('v1')),loadRuntime(options('v1'))]);
 assert.equal(calls,1);assert.equal(a.data,b.data);assert.equal((await loadRuntime(options('v1'))).cache,'parsed');
 assert.equal(calls,1);assert.equal((await loadRuntime(options('v2'))).data.data_version,'v2');assert.equal(calls,2);
 await assert.rejects(loadRuntime(options('v3',true)));assert(!global.parent.__ARK_PARSED_CORPUS__);
 assert.equal((await loadRuntime(options('v3'))).data.data_version,'v3');
 }finally{if(saved===undefined)delete global.parent;else global.parent=saved;}
});
