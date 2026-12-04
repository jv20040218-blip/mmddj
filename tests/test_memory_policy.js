'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../extensions/arknights-copy-worldbook/core/plugin');
const {createNativeHost}=require('../extensions/arknights-copy-worldbook/core/native_host');
const {createManager}=require('../extensions/arknights-copy-worldbook/core/manager_bridge');
const clone=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 let current='A';const db=new Map(),meta={A:{variables:{}},B:{variables:{}}};
 const baseline={entries:{1:{uid:1,comment:'[角色]:奥尔佳',content:'奥尔佳的官方资料',key:['奥尔佳'],disable:false},2:{uid:2,comment:'[角色]:奥尔佳（学生）',content:'学生形态资料',key:['奥尔佳'],disable:true}}};
 const chat=[{is_user:true,mes:'公爵委托诺亚担任奥尔佳的私人护卫。'},{is_user:false,mes:'奥尔佳接过蜂蜜热茶。'}];
 const root={SillyTavern:{getContext:()=>({characters:[{avatar:'ark.png',data:{extensions:{world:'BASE'}}}],characterId:0,getCurrentChatId:()=>current,chatMetadata:meta[current],chat:current==='A'?chat:[]})}};
 const io={baseline:async()=>clone(baseline),read:async n=>clone(db.get(n)||{entries:{}}),write:async(n,d)=>db.set(n,clone(d)),saveChat:async()=>{}};
 const host=createNativeHost(root,{io}),plugin=F.createCopyWorldbookPlugin(host),manager=createManager(plugin,host);
 manager.setData({data_version:'test',actors:{actors:[{actor_id:'olga',canonical_name:'奥尔佳',states:[{entry_id:1,label:'本格'},{entry_id:2,label:'学生'}]}]},routes:{routes:[]}});
 return{host,plugin,manager,baseline,db,meta,setCurrent:x=>current=x};
}
const turn=(id,memory)=>'<ark_turn>'+JSON.stringify({memory_updates:[{character_id:id,memory}]})+'</ark_turn>';
test('real form readback uses the display label and exact selected form ID',async()=>{
 const f=fixture();await f.host.prepare('A');f.manager.setData({data_version:'labels',actors:{actors:[{actor_id:'olga',canonical_name:'奥尔佳',states:[{entry_id:1,label:'本格'},{entry_id:2,label:'学生'}]}]},routes:{routes:[]}});
 await f.manager.enable();await f.manager.selectForm('奥尔佳','2');
 const actor=f.manager.listCharacters().characters.find(a=>a.name==='奥尔佳');
 assert.equal(actor.current_form,'学生');assert.equal(actor.current_form_id,'2');
});
test('unprepared native memory host never breaks console initialization',()=>{
 const f=fixture();assert.equal(f.plugin.independentMemoryPrompt('A'),'');
});
test('empty list neither fabricates a character nor asks for summary',async()=>{
 const f=fixture();await f.host.prepare('A');f.plugin.enableCloneMode('A');
 const p={chat:[{role:'user',content:'继续'}]};f.plugin.attachArchiveSummaryPrompt('A',p);
 assert.equal(p.chat.length,1);assert.equal(f.plugin.onVisibleGenerationComplete('A',{rawText:turn('olga','故事'),messageId:4}).reason,'no_independent_characters');
 assert.equal(Object.keys(f.plugin.loadSidecar('A').characters).length,0);
});
test('manual creation persists an independent entry, disables every original, and retains baseline',async()=>{
 const f=fixture(),before=JSON.stringify(f.baseline);await f.host.prepare('A');
 await f.manager.createIndependent('奥尔佳');
 const rows=f.host.readBook(f.meta.A.world_info),own=rows.find(e=>e.character_id==='olga'&&!e.memory_shadow);
 assert(own.enabled);assert.match(own.content,/官方资料/);
 assert.deepEqual(rows.filter(e=>e.memory_shadow).map(e=>e.source_uid).sort(),[1,2]);
 assert(rows.filter(e=>e.memory_shadow).every(e=>e.disable&&!e.enabled));
 assert.equal(JSON.stringify(f.baseline),before);assert(f.db.get(f.meta.A.world_info));
 await assert.rejects(f.manager.selectForm('奥尔佳','2'),/独立记忆/);
});
test('list prompt, visible-turn memory, native persistence and next-turn recall form one path',async()=>{
 const f=fixture();await f.host.prepare('A');await f.manager.createIndependent('奥尔佳');
 const prompt={chat:[]};f.plugin.attachArchiveSummaryPrompt('A',prompt);f.plugin.attachArchiveSummaryPrompt('A',prompt);
 assert.equal(prompt.chat.length,1);assert.match(prompt.chat[0].content,/公爵委托/);assert.match(prompt.chat[0].content,/角色记忆｜姓名/);
 const opts={rawText:turn('olga','诺亚受公爵委托担任奥尔佳私人护卫。'),messageId:4,swipeId:0,branchId:0};
 assert(f.plugin.onVisibleGenerationComplete('A',opts).ok);await f.host.flush();
 assert.equal(f.plugin.onVisibleGenerationComplete('A',opts).changed,0);
 assert.equal(f.plugin.loadSidecar('A').characters.olga.dynamic.main.non_canon_events.length,1);
 assert.match(f.plugin.independentMemoryPrompt('A'),/诺亚受公爵委托/);
 const native=Object.values(f.db.get(f.meta.A.world_info).entries).find(e=>e.character_id==='olga'&&!e.memory_shadow);
 assert.match(native.content,/私人护卫/);
 assert(f.manager.listCharacters().characters.find(c=>c.name==='奥尔佳').memory_enabled);
});
test('regeneration invalidates old memory before its replacement is recorded',async()=>{
 const f=fixture();await f.host.prepare('A');await f.manager.createIndependent('奥尔佳');
 f.plugin.onVisibleGenerationComplete('A',{rawText:turn('olga','旧分支约定'),messageId:4,swipeId:0});
 f.plugin.invalidateArchiveContributions('A',{messageId:4});
 assert(!f.plugin.independentMemoryPrompt('A').includes('旧分支约定'));
 f.plugin.onVisibleGenerationComplete('A',{rawText:turn('olga','新分支约定'),messageId:4,swipeId:1});
 const prompt=f.plugin.independentMemoryPrompt('A');assert(prompt.includes('新分支约定'));assert(!prompt.includes('旧分支约定'));
});
test('unknown names need supplied facts and different chats do not share memory',async()=>{
 const f=fixture();await f.host.prepare('A');await assert.rejects(f.manager.createIndependent('新角色'),/手动填写/);
 await f.manager.createIndependent('新角色','用户填写的角色资料');
 assert.equal(f.plugin.independentTargets('A').length,1);
 f.setCurrent('B');await f.host.prepare('B');assert.equal(f.plugin.independentMemoryPrompt('B'),'');
});
test('unauthorized IDs and malformed controls cannot write facts',async()=>{
 const f=fixture();await f.host.prepare('A');await f.manager.createIndependent('奥尔佳');
 assert.equal(f.plugin.onVisibleGenerationComplete('A',{rawText:turn('stranger','伪造事实'),messageId:5}).changed,0);
 assert.equal(f.plugin.onVisibleGenerationComplete('A',{rawText:'<ark_turn>{bad}</ark_turn>',messageId:5}).ok,false);
 assert(!f.plugin.independentMemoryPrompt('A').includes('伪造事实'));
});
test('handwritten profile is preserved but its old enabled copy is replaced',async()=>{
 const f=fixture();await f.host.prepare('A');const ptr=f.plugin.enableCloneMode('A');
 f.host.writeBook(ptr.book,[{uid:90,comment:'[角色]:奥尔佳',content:'玩家补充资料',keys:['奥尔佳'],enabled:true}]);
 await f.manager.createIndependent('奥尔佳');
 const rows=f.host.readBook(ptr.book);assert.equal(rows.filter(e=>e.enabled&&!e.disable).length,1);
 assert.match(rows.find(e=>e.enabled).content,/玩家补充资料/);assert.equal(new Set(rows.map(e=>e.uid)).size,rows.length);
});
test('visible current-status memory can be recorded without a hidden control block',async()=>{
 const f=fixture();await f.host.prepare('A');await f.manager.createIndependent('奥尔佳');
 const result=f.plugin.onVisibleGenerationComplete('A',{rawText:'当前情况\n角色记忆｜奥尔佳：诺亚是公爵雇佣的护卫。\n角色记忆｜陌生人：无权写入。',messageId:6});
 assert.equal(result.changed,1);assert.match(f.plugin.independentMemoryPrompt('A'),/诺亚是公爵雇佣的护卫/);
 assert.equal(Object.keys(f.plugin.loadSidecar('A').characters).length,1);
});
test('independent takeover suppresses exact original chapter forms while retaining the new profile',async()=>{
 const f=fixture();
 f.baseline.entries[3]={uid:3,comment:'[角色]:奥尔佳（剧情·人们我们·1）',content:'原剧情角色资料',key:['奥尔佳'],disable:false};
 await f.host.prepare('A');
 f.manager.setData({data_version:'chapter',actors:{actors:[{actor_id:'olga',canonical_name:'奥尔佳',states:[{entry_id:1},{entry_id:2},{entry_id:3}]}]},routes:{routes:[]}});
 await f.manager.createIndependent('奥尔佳');
 const ptr=f.meta.A.world_info,own=f.host.readBook(ptr).find(e=>e.enabled);
 const result=f.plugin.filterOutboundPrompt({entries:[...Object.values(f.baseline.entries),own]},'A');
 assert(result.payload.entries.filter(e=>e.uid<=3).every(e=>!e.enabled&&!e.content));
 assert(result.payload.entries.find(e=>e.uid===own.uid).content);
});
