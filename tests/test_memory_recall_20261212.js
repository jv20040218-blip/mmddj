'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMemoryHost,createCopyWorldbookPlugin}=require('../extensions/arknights-copy-worldbook/core/plugin');
const {createManager}=require('../extensions/arknights-copy-worldbook/core/manager_bridge');
const Recall=require('../extensions/arknights-copy-worldbook/core/memory_recall');
const {createNativeHost}=require('../extensions/arknights-copy-worldbook/core/native_host');

function fixture() {
  const messages=[{is_user:true,mes:'花房初遇，爱理递给诺亚一杯红茶。'},{is_user:false,mes:'<wave_plan>不可见</wave_plan>初次会面。'}];
  const host=createMemoryHost({chatId:'A'});host.identity=()=>({chat:'A',key:'ark:A',context:{chat:messages}});
  host.flush=async()=>{};
  const p=createCopyWorldbookPlugin(host),m=createManager(p,host);
  p.enableCloneMode('A');
  const create=(name,id)=>p.createIndependentMemory('A',{canonical_name:name,character_id:id,aliases:[name]},
    {content:'基本信息：\n档案正文\n\n经历：\n保留原始经历',keys:[name],form_id:12,label:'演奏家',entry_id:12},[]);
  create('爱理','airi');
  const details=()=>m.memoryDetails('airi');
  const edit=change=>p.editIndependent('A','airi',change,details().stamp);
  function visible(i,updates=[]) {
    const rawText='成功回复。<ark_turn>'+JSON.stringify({memory_updates:updates})+'</ark_turn>';
    messages[i]={mes:rawText,is_user:false,swipe_id:0};
    return p.onVisibleGenerationComplete('A',{source:'visible',messageId:i,rawText,swipeId:0,branchId:0});
  }
  return {p,m,host,messages,create,details,edit,visible};
}
const promptRecords=p=>JSON.parse(p.independentMemoryPrompt('A').split('\n')[1]);

test('opening is scoped per character and consumed only after a completed visible reply, even with zero facts',()=>{
  const f=fixture(),first=f.p.independentMemoryPrompt('A');
  assert.match(first,/花房初遇/);assert(!first.includes('不可见'));
  f.p.onVisibleGenerationComplete('A',{source:'internal',messageId:1,rawText:'内部调用'});
  assert.match(f.p.independentMemoryPrompt('A'),/花房初遇/);
  f.visible(2);assert(!f.p.independentMemoryPrompt('A').includes('花房初遇'));
  const restarted=createCopyWorldbookPlugin(f.host);
  assert(!restarted.independentMemoryPrompt('A').includes('花房初遇'));
  f.create('真希','maki');
  const opening=f.p.independentMemoryPrompt('A').split('\n').find(s=>s.startsWith('首次建档'));
  assert(opening.includes('maki'));assert(!opening.includes('airi'));
  f.visible(3);assert(!f.p.independentMemoryPrompt('A').includes('花房初遇'));
});
test('manual pins, duplicate flags, source categories and undo preserve long original rows and stale checks',()=>{
  const f=fixture(),long='坚持保密，从未透露故乡，也没有委托公爵送信。'.repeat(5);
  f.edit({kind:'add',text:long});
  const before=f.details();const key=before.rows[0].key;
  assert.equal(before.rows[0].category,'知情范围');
  f.edit({kind:'pin',key,pinned:true});assert(f.details().rows[0].pinned);assert(f.details().can_undo);
  assert.throws(()=>f.p.editIndependent('A','airi',{kind:'pin',key,pinned:false},before.stamp),/资料已变化/);
  f.edit({kind:'undo'});assert.equal(f.details().rows[0].pinned,false);
  f.visible(2,[{character_id:'airi',memory:long}]);assert.equal(f.details().pending_commit_rows.length,1);
  assert(!f.details().can_undo);f.visible(3);assert.equal(f.details().pending_commit_rows.length,0);
  const d=f.edit({kind:'save',pins:[{key,pinned:true}],affinity:40});
  assert.equal(d.rows.length,2);assert(d.rows[0].pinned);assert(d.rows[1].duplicate);assert.equal(d.rows[1].message_id,2);
  assert.equal(d.rows[1].sections['经历'],long);assert.equal(d.affinity,40);
  f.edit({kind:'delete',key});assert.equal(f.details().rows.length,1);
  assert.equal(f.m.listCharacters().characters.find(r=>r.name==='爱理').memory_count,1);
});
test('long saves keep exact sources while the prompt recalls the current topic, obligations, pins and latest facts',()=>{
  const f=fixture(),store=f.p.loadSidecar('A'),r=store.characters.airi;
  const events=Array.from({length:500},(_,i)=>'第'+i+'件往事，她去车站买当天的报纸。');
  events[2]='无关的早期往事，旅行在即。';events[3]='她把蓝宝石戒指放在车票盒里。';
  events[11]='她答应真希绝不外传这个地址。';events[18]='钉住这件毫无上下文的往事。';
  r.memory_contributions=Object.fromEntries(events.map((s,i)=>['m'+i,{manual:true,active:true,message_id:i,sections:{经历:s}}]));
  r.dynamic={main:{non_canon_events:events,relationship:'同行旅伴'}};r.memory_pins={m18:true};
  f.p.recompileAndWrite('A',store);
  const original=f.p.loadSidecar('A'),book=f.host.readStoryMeta('A').book;
  f.messages.push({is_user:true,mes:'爱理，蓝宝石戒指呢？'});
  const row=promptRecords(f.p)[0];
  assert(row.omitted>100);assert.equal(row.relationship,'同行旅伴');
  for(const i of [3,11,18,499])assert(row.remembered.includes(events[i]),'missing event '+i);
  assert(!row.remembered.includes(events[2]));assert(row.remembered.join('').length<=Recall.EVENT_BUDGET);
  assert.deepEqual(f.p.loadSidecar('A'),original);assert.equal(f.details().rows.length,500);
  const entry=f.host.readBook(book).find(e=>e.character_id==='airi'&&!e.memory_shadow);
  assert(entry.content.includes(events[2]));
  const projection=f.p.filterOutboundPrompt({chatLore:[{...entry,world:book},{...entry,world:'unrelated'}]},'A').payload.chatLore;
  assert(!projection[0].content.includes(events[2]));assert(projection[0].content.includes('保留原始经历'));
  assert(projection[1].content.includes(events[2]));assert(f.host.readBook(book)[0].content.includes(events[2]));
});
test('a pin survives manual compression without reviving old raw text or adding model requests',()=>{
  const f=fixture();const a=f.edit({kind:'add',text:'原始记忆一'}),key=a.rows[0].key;
  f.edit({kind:'compress-range',keys:[key],groups:[{sources:[key],text:'合并后的有效经历'}]});
  f.edit({kind:'save',pins:[{key,pinned:true}]});
  assert.deepEqual(promptRecords(f.p)[0].remembered,['合并后的有效经历']);
  assert.equal(f.details().rows[0].sections['经历'],'原始记忆一');
  assert.equal(f.p.metrics.llm_calls,0);
});
test('a 500-role catalogue reads the archive once per list regardless of role count and defers its stamp',()=>{
  for(const count of [5,20,40]) {
    const host=createMemoryHost({chatId:'A',baseEntries:Array.from({length:500},(_,i)=>({uid:i+1,comment:'[角色]:角色'+i,content:'原始资料'}))});
    const p=createCopyWorldbookPlugin(host),m=createManager(p,host);
    const store=p.loadSidecar('A');
    for(let i=0;i<count;i++)store.characters['ind'+i]={canonical_name:'角色'+i,memory_enabled:true,
      selection:{primary:'active'},forms:{active:{form_id:'active',entry_id:i+1,label:'本档资料'}},
      memory_contributions:Object.fromEntries(Array.from({length:100},(_,j)=>['key'+j,{active:true,message_id:j,sections:{经历:'经历'+j}}]))};
    host.writeSidecar('A',store);
    let reads=0,stamps=0;
    const read=host.readSidecar,stamp=p.memoryStamp;
    host.readSidecar=id=>{reads++;return read(id);};p.memoryStamp=r=>{stamps++;return stamp(r);};
    const result=m.listCharacters();assert(result.ok,result.reason);
    assert.equal(result.characters.length,500);assert.equal(reads,1);assert.equal(stamps,0);
    const row=result.characters.find(c=>c.name==='角色0');
    assert.equal(row.memory_count,100);assert.equal(row.memory_id,'ind0');assert.equal(row.memory_last_message,99);
    assert(row.memory_stamp);assert(row.memory_stamp);assert.equal(stamps,1);assert.equal(reads,1);
    assert.equal(m.listPortraitForms().characters.length,count);
  }
});
test('string payloads receive the memory instructions exactly once',()=>{
  const f=fixture(),packet={prompt:'正文'};
  f.p.attachArchiveSummaryPrompt('A',packet);f.p.attachArchiveSummaryPrompt('A',packet);
  assert.equal(packet.prompt.match(/【独立角色记忆名单】/g).length,1);
});
test('native roster snapshots stay stale after an edit and a turn updates only committed owners before verified reload',async()=>{
  const chat=[],metadata={},disk=new Map(),base={entries:{
    1:{uid:1,comment:'[角色]:爱理',key:['爱理'],content:'音乐家'},
    2:{uid:2,comment:'[角色]:真希',key:['真希'],content:'随行'},
    3:{uid:3,comment:'[角色]:爱理（旅行）',key:['爱理'],content:'旅途中',disable:true}}};
  const root={SillyTavern:{getContext:()=>({characterId:0,characters:[{avatar:'ark.png',data:{extensions:{world:'main'}}}],
    getCurrentChatId:()=> 'A',chatMetadata:metadata,chat})}};
  const io={baseline:async()=>structuredClone(base),live:async()=>structuredClone(base),saveChat:async()=>{},
    read:async name=>structuredClone(disk.get(name)),write:async(name,value)=>{disk.set(name,structuredClone(value));}};
  function session() {
    const host=createNativeHost(root,{io}),p=createCopyWorldbookPlugin(host),m=createManager(p,host);
    m.setData({data_version:'fixture',actors:{actors:[]},routes:{routes:[]}});
    return {host,p,m};
  }
  const {host,p,m}=session();await m.openCurrent('A');
  const {character_id:id}=await m.createIndependent('爱理');await m.createIndependent('真希');
  let full=0,patches=[],saves=0;
  const read=host.readSidecar,patch=host.patchMemoryEntries,save=host.writeSidecar;
  host.readSidecar=chat=>{full++;return read(chat);};
  host.writeSidecar=(chat,data)=>{saves++;return save(chat,data);};
  host.patchMemoryEntries=(name,updates)=>{patches.push(updates.map(row=>row.character_id));return patch(name,updates);};
  const actor=m.listCharacters().characters.find(a=>a.name==='爱理'),portrait=m.listPortraitForms();
  assert.equal(full,0);assert.equal(portrait.characters.length,2);
  const reply=(memory)=>{
    const messageId=chat.length,rawText='回复。<ark_turn>'+JSON.stringify({memory_updates:memory?[{character_id:id,memory}]:[]})+'</ark_turn>';
    chat.push({is_user:false,mes:rawText,swipe_id:0});
    const result=p.onVisibleGenerationComplete('A',{messageId,source:'visible',rawText,swipeId:0,branchId:0});
    assert(result.ok,result.error);
  };
  reply('答应替诺亚保管一份旧乐谱。');
  assert.equal(saves,1);assert.deepEqual(patches,[]);
  await assert.rejects(m.replaceIndependentBase('爱理','3',actor.memory_stamp),/资料已变化/);
  reply('收到音乐馆寄来的回信。');assert.equal(saves,2);assert.deepEqual(patches,[[id]]);
  await host.flush();
  const reload=session();await reload.m.openCurrent('A');const details=reload.m.memoryDetails(id);
  assert.equal(details.rows.length,1);assert.equal(details.pending_commit_rows.length,1);
  const book=reload.host.readBook(metadata.world_info),entry=book.find(e=>e.character_id===id&&!e.memory_shadow);
  assert.match(entry.content,/旧乐谱/);assert(!entry.content.includes('寄来的回信'));
  assert(!reload.host.readBookIndex(metadata.world_info).some(row=>'content' in row));
  const packet=reload.p.filterOutboundPrompt({chatLore:[{...entry,world:metadata.world_info}]},'A').payload;
  assert(packet.chatLore[0].content.includes('音乐家'));assert(!packet.chatLore[0].content.includes('旧乐谱'));
});
test('30, 100, 300 and 500 floor sessions keep the complete history, retain current context and never call a model',()=>{
  for(const n of [30,100,300,500]){
    const f=fixture(),s=f.p.loadSidecar('A'),r=s.characters.airi;
    const events=Array.from({length:n},(_,i)=>'第'+i+'次旅行，她和同行者去车站询问当日班次。');
    events[0]='初次相识时，曾约定金沙河畔会面。';
    r.dynamic={main:{non_canon_events:events}};r.memory_contributions={};
    for(let i=0;i<n;i++)r.memory_contributions['k'+i]={manual:true,message_id:i,active:true,sections:{经历:events[i]}};
    f.p.recompileAndWrite('A',s);
    f.messages.length=0;
    for(let i=0;i<n;i++)f.messages.push({is_user:i%2===1,mes:i===n-1?'金沙河畔见。':'继续。'});
    const before=f.p.metrics.clone_writes,selected=promptRecords(f.p)[0];
    assert(selected.remembered.includes(events[0]));assert(selected.remembered.includes(events.at(-1)));
    assert.equal(selected.remembered.length+(selected.omitted||0),n);
    assert.equal(f.p.metrics.llm_calls,0);assert.equal(f.p.metrics.clone_writes,before);
    assert.equal(f.details().rows.length,n);
  }
});
