'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createNativeHost}=require('../extensions/arknights-copy-worldbook/core/native_host');
const {createManager}=require('../extensions/arknights-copy-worldbook/core/manager_bridge');
const {createCopyWorldbookPlugin}=require('../extensions/arknights-copy-worldbook/core/plugin');
function row(uid,name,content) {return {uid,comment:name,content,key:[name],disable:false};}
function fixture(){
  const base={entries:{1:row(1,'[角色]:塔露拉','最早资料')}};
  const live=structuredClone(base);live.entries[2]=row(2,'[角色]:爱理','初见');live.entries[3]=row(3,'[地点]:村镇','旧地形');
  const books=new Map(),meta={A:{},B:{}},messages={A:[],B:[]};
  let current='A',reads=0,fail=false;
  const root={SillyTavern:{getContext:()=>({characterId:0,characters:[{avatar:'ark.png',data:{extensions:{world:'master'}}}],
    getCurrentChatId:()=>current,chatMetadata:meta[current],chat:messages[current]})}};
  const io={baseline:async()=>structuredClone(base),live:async n=>{assert.equal(n,'master');reads++;if(fail)throw Error('offline');return structuredClone(live);},
    read:async n=>structuredClone(books.get(n)),write:async(n,v)=>{assert.notEqual(n,'master');books.set(n,structuredClone(v));},saveChat:async()=>{}};
  function session(){const host=createNativeHost(root,{io}),p=createCopyWorldbookPlugin(host),m=createManager(p,host);
    m.setData({data_version:'v',actors:{actors:[]},routes:{routes:[]}});return{host,p,m};}
  const f=session();
  function reply(i,updates,swipe=0,archive=false){
    const m=messages[current][i]||{extra:{}};const raw='本轮互动。'+(archive?'<!--ARK_ARCHIVE_SUMMARY '+JSON.stringify({characters:updates.map(e=>({...e,sections:e.memory?{'经历':e.memory}:{}}))})+' -->':
      '<ark_turn>'+JSON.stringify({memory_updates:updates})+'</ark_turn>');
    m.is_user=false;m.mes=raw;m.swipe_id=swipe;messages[current][i]=m;
    return f.p.onVisibleGenerationComplete(current,{source:'visible',rawText:raw,messageId:i,branchId:swipe,swipeId:swipe});
  }
  const projection=(h=f.host)=>{const v={characterLore:[...Object.values(live.entries).map(e=>({...e,world:'master'})),{uid:91,world:'another',content:'其他书'}],chatLore:[]};h.projectSnapshot(current,v);return v.characterLore;};
  return {...f,live,books,meta,messages,session,reply,projection,reads:()=>reads,fail:()=>{fail=true;},switchTo:n=>{current=n;}};
}

test('changing an independent base preserves all memory sources, compression, affinity and stable IDs',async()=>{
 const f=fixture();f.live.entries[4]=row(4,'[角色]:塔露拉(斗士)','斗士资料。最早资料');
 await f.m.openCurrent('A');
 const actor=()=>f.m.listCharacters().characters.find(a=>a.name==='塔露拉');
 const child=actor().forms.find(a=>a.id==='1'),fighter=actor().forms.find(a=>a.id==='4');
 assert(child&&fighter);
 const id=(await f.m.createIndependent('塔露拉',undefined,child.id)).character_id;
 await f.m.editMemory(id,{kind:'save',locked:false},f.m.memoryDetails(id).stamp);
 f.reply(1,[{character_id:id,memory:'与玩家共同走过北方的小镇，记住约定与同行者的名字。'.repeat(2),affinity_delta:3,profile_changes:[{from:'最早资料',to:'旧形态演变',evidence:'本轮互动'}]}]);f.reply(3,[]);
 let d=f.m.memoryDetails(id);
 await f.m.editMemory(id,{kind:'add',text:'手动补录的约定'},d.stamp);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'add',text:'随后删除的记忆'},d.stamp);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'delete',key:d.rows.find(r=>r.sections['经历']==='随后删除的记忆').key},d.stamp);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'compress-range',keys:d.rows.map(r=>r.key),groups:[{sources:d.rows.map(r=>r.key),text:'保留压缩后的共同经历'}]},d.stamp);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'save',affinity:42,locked:false},d.stamp);
 f.reply(5,[{character_id:id,memory:'尚待下一楼确认的记忆',affinity_delta:2}]);
 // Profile changes from the old base remain archived but must not override the new chosen base.
 const before=f.p.loadSidecar('A').characters[id];
 const protectedFields=['memory_contributions','memory_base','memory_deleted','memory_compression','user_affinity','affinity_base','selection','clone_uid','character_id'];
 assert(f.m.memoryDetails(id).content.includes('旧形态演变'));
 await f.m.replaceIndependentBase('塔露拉',fighter.id,f.m.memoryDetails(id).stamp);
 const after=f.p.loadSidecar('A').characters[id];
 for(const key of protectedFields)assert.deepEqual(after[key],before[key],key);
 assert.equal(after.profile_locked,false);assert.equal(f.m.memoryDetails(id).content,'斗士资料。最早资料');
 assert(after.dynamic.main.non_canon_events.includes('保留压缩后的共同经历'));
 assert.equal(f.m.memoryDetails(id).affinity,44);assert.equal(actor().base_form_id,'4');
 assert.equal(actor().current_form_id,before.selection.primary);
 assert(f.p.compileBook('A').entries.some(r=>r.uid===before.clone_uid&&r.content.includes('斗士资料')));
 assert(!f.projection().some(r=>[1,4].includes(r.uid)));
 const reopened=f.session();await reopened.m.openCurrent('A');assert.equal(reopened.m.memoryDetails(id).base_form.form_id,'4');
 for(const key of protectedFields)assert.deepEqual(reopened.p.loadSidecar('A').characters[id][key],before[key],key+' after reopen');
 await reopened.m.editMemory(id,{kind:'undo'},reopened.m.memoryDetails(id).stamp);
 assert(reopened.m.memoryDetails(id).content.includes('旧形态演变'));assert.equal(reopened.m.memoryDetails(id).affinity,44);
 await f.m.replaceIndependentBase('塔露拉',fighter.id,f.m.memoryDetails(id).stamp);
 f.reply(7,[{character_id:id,memory:'换成斗士后仍然继续同行',affinity_delta:3,profile_changes:[{from:'斗士资料',to:'历战斗士资料',evidence:'本轮互动'}]}]);f.reply(9,[]);
 assert.equal(f.m.memoryDetails(id).affinity,47);assert(f.m.memoryDetails(id).rows.some(r=>r.sections['经历']==='换成斗士后仍然继续同行'));
 assert(f.m.memoryDetails(id).content.includes('历战斗士资料'));
 assert(f.m.memoryDetails(id).rows.some(r=>r.sections['经历']==='尚待下一楼确认的记忆'));
});

test('base replacement validates source and stale confirmation without changing the archive',async()=>{
 const f=fixture();f.live.entries[4]=row(4,'[角色]:塔露拉(斗士)','斗士资料');await f.m.openCurrent('A');
 const id=(await f.m.createIndependent('塔露拉',undefined,'1')).character_id;
 const stamp=f.m.memoryDetails(id).stamp;f.reply(1,[{character_id:id,affinity_delta:2}]);
 const before=f.p.loadSidecar('A');
 await assert.rejects(f.m.replaceIndependentBase('塔露拉','4',stamp),/已变化/);
 await assert.rejects(f.m.replaceIndependentBase('塔露拉','2',f.m.memoryDetails(id).stamp),/不存在/);
 await assert.rejects(f.m.replaceIndependentBase('塔露拉','4'),/重新打开/);
 assert.deepEqual(f.p.loadSidecar('A'),before);
 // Existing saves made before base-form metadata was introduced are supported.
 const legacy=f.p.loadSidecar('A');delete legacy.characters[id].memory_base_form;delete legacy.characters[id].character_id;
 f.p.recompileAndWrite('A',legacy);
 const list=f.m.listCharacters();assert(list.ok,list.reason);
 const actor=list.characters.find(a=>a.name==='塔露拉');assert.equal(actor.base_form_id,'1');assert(actor.memory_stamp);
 await f.m.replaceIndependentBase('塔露拉','4',actor.memory_stamp);assert.equal(f.m.memoryDetails(id).base_form.form_id,'4');
});
test('outbound memory rules require a visible affinity row and the matching hidden delta',async()=>{
 const f=fixture();await f.m.openCurrent('A');await f.m.createIndependent('爱理');
 const prompt=f.p.independentMemoryPrompt('A');
 assert.match(prompt,/好感｜姓名：本轮结算值\/100/);
 assert.match(prompt,/没有增进写\+0/);
 assert.match(prompt,/不可只在可见好感行中写增量/);
 assert.match(prompt,/"affinity_delta":2/);
 const envelope={chat:[{role:'user',content:'继续交谈。'}]};const original=envelope.chat;
 f.p.attachArchiveSummaryPrompt('A',envelope);
 assert.equal(envelope.chat,original);
 assert(envelope.chat.some(m=>m.content.includes('【独立角色记忆名单】')));
});
test('one independent chat book, pinned complete published content including custom characters and places',async()=>{
 const f=fixture();await Promise.all([f.m.openCurrent('A'),f.m.openCurrent('A')]);assert.equal([...f.books.keys()].filter(n=>n.startsWith('ARK-ChatLore-')).length,1);assert.equal(f.reads(),1);
 assert(f.m.listCharacters().characters.some(a=>a.name==='爱理'));assert(!f.m.listCharacters().characters.some(a=>a.name.includes('村镇')));
 f.live.entries[4]=row(4,'[角色]:忒提斯','新人物');f.live.entries[3].content='新的地形';
 const reopened=f.session();await reopened.m.openCurrent('A');assert.equal(f.reads(),1);
 assert(!reopened.m.listCharacters().characters.some(a=>a.name==='忒提斯'));assert(f.projection(reopened.host).some(e=>e.content==='旧地形'));
 await reopened.m.reloadMainBook();assert.equal(f.reads(),2);assert(reopened.m.listCharacters().characters.some(a=>a.name==='忒提斯'));
 assert(f.projection(reopened.host).some(e=>e.content==='新的地形'));assert(f.projection(reopened.host).some(e=>e.world==='another'));
 f.switchTo('B');await f.m.openCurrent('B');assert.notEqual(f.meta.A.world_info,f.meta.B.world_info);assert(f.m.listCharacters().characters.some(a=>a.name==='忒提斯'));
});
test('manual reload updates the current copy only and preserves the complete independent character',async()=>{
 const f=fixture();await f.m.openCurrent('A');await f.m.selectForm('塔露拉','1');
 const {character_id:id}=await f.m.createIndependent('爱理');f.reply(1,[{character_id:id,affinity_delta:3,memory:'与玩家分享晚餐'}]);f.reply(3,[]);
 const before=f.p.loadSidecar('A').characters[id];
 f.live.entries[1].content='修订资料';f.live.entries[2].content='主书改写爱理';f.live.entries[4]=row(4,'[角色]:爱理（成年）','新的同名形态');
 await f.m.reloadMainBook();const store=f.p.loadSidecar('A');assert.deepEqual(store.characters[id],before);
 assert.equal(store.characters.native_1.forms['1'].content,'修订资料');assert.equal(f.m.memoryDetails(id).affinity,3);
 assert(!f.projection().some(e=>[2,4].includes(e.uid)));assert(f.p.independentMemoryPrompt('A').includes('与玩家分享晚餐'));
 f.fail();await assert.rejects(f.m.reloadMainBook(),/offline/);assert.deepEqual(f.p.loadSidecar('A').characters[id],before);
});
test('switching chat during reload cannot apply the result to either save',async()=>{
 const f=fixture();await f.m.openCurrent('A');const original=f.host.fetchSnapshot;let go,started;
 const barrier=new Promise(r=>started=r);
 f.host.fetchSnapshot=async chat=>{const pin=await original(chat); started();await new Promise(r=>go=r);return pin;};
 const work=f.m.reloadMainBook();await barrier;f.switchTo('B');go();await assert.rejects(work,/切换|scope/);assert(!f.meta.B.world_info);
});
test('affinity is scoped, source-based, capped, independent of memory and deduplicated',async()=>{
 const f=fixture();await f.m.openCurrent('A');const id=(await f.m.createIndependent('爱理')).character_id;
 const delta=(n=5)=>[{character_id:id,affinity_delta:n}];f.reply(1,delta());f.reply(1,[...delta(),...delta()]);assert.equal(f.m.memoryDetails(id).affinity,5);
 f.reply(2,delta(6));f.reply(3,delta(-1));f.reply(4,delta(2.5));f.reply(5,[{character_id:'not-listed',affinity_delta:5}]);
 assert.equal(f.m.memoryDetails(id).affinity,5);f.reply(6,delta(4),0,true);assert.equal(f.m.memoryDetails(id).affinity,9);
 for(let i=7;i<=29;i++)f.reply(i,delta());assert.equal(f.m.memoryDetails(id).affinity,100);assert.match(f.p.independentMemoryPrompt('A'),/"好感":100/);
 f.messages.A.splice(7);assert.equal(f.m.memoryDetails(id).affinity,9);f.messages.A[6].mes='已经编辑';assert.equal(f.m.memoryDetails(id).affinity,5);
 f.reply(1,delta(2),1);assert.equal(f.m.memoryDetails(id).affinity,2);assert.equal(f.m.memoryDetails(id).rows.length,0);
 await f.host.flush();const reopened=f.session();await reopened.m.openCurrent('A');assert.equal(reopened.m.memoryDetails(id).affinity,2);
 f.switchTo('B');await f.m.openCurrent('B');await f.m.createIndependent('爱理');assert.equal(f.m.memoryDetails(id).affinity,0);
});
test('an oversized memory and a valid affinity increment are handled separately; no follow-up AI',async()=>{
 const f=fixture();await f.m.openCurrent('A');const id=(await f.m.createIndependent('爱理')).character_id;
 const r=f.reply(1,[{character_id:id,memory:'字'.repeat(31),affinity_delta:2}]);assert.equal(r.shortened,0);f.reply(3,[]);
 const d=f.m.memoryDetails(id);assert.equal(d.affinity,2);assert.deepEqual(d.pending,[]);assert.equal(d.rows.length,1);assert.equal(Array.from(d.rows[0].sections['经历']).length,31);
 assert.match(f.p.independentMemoryPrompt('A'),/生成本次正文.*30字/);assert.equal(f.m.refineShortMemories,undefined);
});

test('independent creation uses the clicked native form without first switching it',async()=>{
 const f=fixture();await f.m.openCurrent('A');
 const actor=f.m.listCharacters().characters.find(a=>a.name==='爱理');
 const result=await f.m.createIndependent('爱理',undefined,actor.forms[0].id);
 assert(f.m.memoryDetails(result.character_id).content.includes('初见'));
 await assert.rejects(f.m.createIndependent('塔露拉',undefined,'nonexistent-form'),/已不存在/);
});

test('manual affinity value is saved, survives reopen, and later gains start from it',async()=>{
 const f=fixture();await f.m.openCurrent('A');const id=(await f.m.createIndependent('爱理')).character_id;
 const delta=n=>[{character_id:id,affinity_delta:n}];
 f.reply(1,delta(5));
 let d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'save',affinity:'40'},d.stamp);
 assert.equal(f.m.memoryDetails(id).affinity,40);
 f.reply(3,delta(3));assert.equal(f.m.memoryDetails(id).affinity,43);
 f.messages.A.splice(3);assert.equal(f.m.memoryDetails(id).affinity,40);
 const reopen=f.session();await reopen.m.openCurrent('A');assert.equal(reopen.m.memoryDetails(id).affinity,40);
 assert.match(reopen.p.independentMemoryPrompt('A'),/"好感":40/);
 f.switchTo('B');await f.m.openCurrent('B');await f.m.createIndependent('爱理');assert.equal(f.m.memoryDetails(id).affinity,0);
});
test('manual affinity accepts0/100, rejects invalid input atomically, and supports undo',async()=>{
 const f=fixture();await f.m.openCurrent('A');const id=(await f.m.createIndependent('爱理')).character_id;
 f.reply(1,[{character_id:id,affinity_delta:5}]);
 for(const affinity of ['',-1,101,1.5,'abc',true]){
  const d=f.m.memoryDetails(id);
  await assert.rejects(f.m.editMemory(id,{kind:'save',affinity,content:'不应保存'},d.stamp),/0至100/);
  assert.equal(f.m.memoryDetails(id).content,d.content);assert.equal(f.m.memoryDetails(id).affinity,5);
 }
 let d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'save',affinity:0},d.stamp);assert.equal(f.m.memoryDetails(id).affinity,0);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'undo'},d.stamp);assert.equal(f.m.memoryDetails(id).affinity,5);
 d=f.m.memoryDetails(id);await f.m.editMemory(id,{kind:'save',affinity:100},d.stamp);assert.equal(f.m.memoryDetails(id).affinity,100);
 f.reply(3,[{character_id:id,affinity_delta:5}]);assert.equal(f.m.memoryDetails(id).affinity,100);
});
test('a fresh affinity event invalidates a stale editor stamp',async()=>{
 const f=fixture();await f.m.openCurrent('A');const id=(await f.m.createIndependent('爱理')).character_id;
 const stale=f.m.memoryDetails(id).stamp;
 f.reply(1,[{character_id:id,affinity_delta:2}]);
 await assert.rejects(f.m.editMemory(id,{kind:'save',affinity:30},stale),/资料已变化/);
 assert.equal(f.m.memoryDetails(id).affinity,2);
});
