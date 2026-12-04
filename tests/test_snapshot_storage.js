'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {createNativeHost}=require('../extensions/arknights-copy-worldbook/core/native_host');
const {createStore,PREFIX,UID,COMMENT}=require('../extensions/arknights-copy-worldbook/core/snapshot_store');
function fixture() {
  const db=new Map(), writes=[],meta={variables:{}};
  const root={SillyTavern:{getContext:()=>({characterId:0,characters:[{avatar:'ark.png',data:{extensions:{world:'master'}}}],getCurrentChatId:()=> 'A',chatMetadata:meta})}};
  const io={baseline:async()=>({entries:{}}),read:async n=>structuredClone(db.get(n)||{entries:{}}),write:async(n,b)=>{writes.push({name:n,bytes:Buffer.byteLength(JSON.stringify(b))});db.set(n,structuredClone(b));},saveChat:async()=>{}};
  const host=()=>createNativeHost(root,{io});
  return{db,writes,meta,io,host};
}
const pin=()=>({reference:require('../extensions/arknights-copy-worldbook/core/book_snapshot').reference,overrides:{1:{uid:1,comment:'[角色]:测试',content:'原始资料'.repeat(200000)}},removed:[]});
async function opened(f) {
  const h=f.host();await h.prepare('A');h.createBook('ARK-ChatLore-test',[]);
  h.writeStoryMeta('A',{book:'ARK-ChatLore-test',lore_mode:'clone'});h.setSnapshot('A',pin());return h;
}
test('large pinned prose is written once; repeated memory saves stay small and reopen identically',async()=>{
  const f=fixture(),h=await opened(f);await h.flush();const before=h.readBaseBook();
  h.writeSidecar('A',{memory:'新的短记忆'});await h.flush();
  const saves=f.writes.filter(w=>w.name==='ARK-ChatLore-test');
  assert(saves.every(w=>w.bytes<2000));assert.equal(f.writes.filter(w=>w.name.startsWith(PREFIX)).length,1);
  const reload=f.host();await reload.prepare('A');assert.deepEqual(reload.readBaseBook(),before);
  assert.deepEqual(reload.readSidecar('A'),{memory:'新的短记忆'});
});
test('simultaneous flushes do not repeat an acknowledged write or chat save',async()=>{
  const f=fixture(),h=await opened(f);let saves=0;f.io.saveChat=async()=>{saves++;};
  await Promise.all([h.flush(),h.flush(),h.flush()]);assert.equal(saves,1);
});
test('legacy embedded pin survives migration including switches and independent rows',async()=>{
  const f=fixture(),h=await opened(f);const p=pin();p.switches={1:false};
  f.db.set('ARK-ChatLore-test',{ark_chat_scope:JSON.stringify(['ark.png','A']),entries:{[UID]:{uid:UID,comment:COMMENT,disable:true,content:JSON.stringify(p)},12:{uid:12,comment:'独立角色',content:'本档资料'}}});
  f.meta.world_info='ARK-ChatLore-test';f.meta.variables.ark_story_v2={book:'ARK-ChatLore-test',lore_mode:'clone'};
  const re=f.host();await re.prepare('A');assert.equal(re.readBaseBook()[0].disable,true);
  re.writeSidecar('A',{memory:'旧档新记忆'});await re.flush();
  assert.equal(f.db.get('ARK-ChatLore-test').entries[12].content,'本档资料');
  const again=f.host();await again.prepare('A');assert.equal(again.readBaseBook()[0].disable,true);
});
test('failed snapshot readback leaves the original chat book intact and permits retry',async()=>{
  const f=fixture(),h=await opened(f),original=f.io.read;let fail=true;
  f.io.read=async n=>fail&&f.db.has(n)?{entries:{}}:original(n);
  await assert.rejects(h.flush(),/校验/);assert(!f.db.has('ARK-ChatLore-test'));
  fail=false;await h.flush();assert(f.db.has('ARK-ChatLore-test'));
});
test('missing or changed shared snapshot is rejected instead of following master edits',async()=>{
  const f=fixture(),s=createStore(f.io),p=await s.save(pin());
  f.db.get(PREFIX+p.snapshot_sha256).entries[UID].content='{}';
  await assert.rejects(createStore(f.io).load(p),/校验/);
});
test('two chats share identical prose but retain different enable switches',async()=>{
  const f=fixture(),s=createStore(f.io),a=pin(),b=pin();a.switches={1:true};b.switches={1:false};
  const pa=await s.save(a),pb=await s.save(b);assert.equal(pa.snapshot_sha256,pb.snapshot_sha256);assert.equal(f.writes.length,1);
  assert.equal((await s.load(pa)).switches[1],true);assert.equal((await s.load(pb)).switches[1],false);
});
