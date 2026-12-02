const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../extensions/arknights-copy-worldbook/core/plugin');
function fixture(){
 const chat=[],host=F.createMemoryHost({chatId:'A'});
 host.identity=()=>({chat:'A',context:{chat}});
 const p=F.createCopyWorldbookPlugin(host);p.enableCloneMode('A');
 p.createIndependentMemory('A',{character_id:'tal',canonical_name:'塔露拉'},{content:'经历：\n- 曾在雪原生活。\n备注：\n目前受黑蛇影响。',keys:['塔露拉']},[]);
 const get=()=>p.memoryDetails('A','tal');
 const edit=c=>p.editIndependent('A','tal',c,get().stamp);
 function turn(text,changes=[]){
   const index=chat.length,raw=text+'\n<ark_turn>'+JSON.stringify({memory_updates:[{character_id:'tal',memory:text,profile_changes:changes}]})+'</ark_turn>';
   chat.push({mes:raw,is_user:false,swipe_id:0});
   assert(p.onVisibleGenerationComplete('A',{messageId:index,swipeId:0,rawText:raw}).ok);return index;
 }
 const content=()=>p.compileBook('A').entries.find(e=>e.character_id==='tal').content;
 return{p,host,chat,get,edit,turn,content};
}
test('worldbook-style profile edits persist and lock only the independent profile',()=>{
 const f=fixture();f.edit({kind:'profile',content:'备注：\n玩家填写的当前资料'});
 assert.match(f.content(),/玩家填写/);assert(f.get().profile_locked);
 assert.equal(f.host.metrics.base_writes,0);
});
test('bulk tail deletion removes sourced facts but retains early and manual facts',()=>{
 const f=fixture();f.turn('保留开局承诺');for(let i=0;i<35;i++)f.turn('新增事实'+i);
 f.edit({kind:'add',text:'玩家独立补记'});f.chat.splice(1);f.p.reconcileMemory('A',true);
 assert.equal(f.get().rows.length,2);assert.match(f.content(),/开局承诺/);assert(!f.content().includes('新增事实'));
});
test('deleting one memory persists across ingestion of the same source and allows a new source',()=>{
 const f=fixture();f.turn('约定明天见面');const r=f.get().rows[0];f.edit({kind:'delete',key:r.key});
 f.p.onVisibleGenerationComplete('A',{messageId:0,swipeId:0,rawText:f.chat[0].mes});assert.equal(f.get().rows.length,0);
 f.chat[0]={mes:'另一件事<ark_turn>{"memory_updates":[{"character_id":"tal","memory":"得到一封信"}]}</ark_turn>',swipe_id:1};
 f.p.reconcileMemory('A');f.p.onVisibleGenerationComplete('A',{messageId:0,swipeId:1,rawText:f.chat[0].mes});
 assert.equal(f.get().rows.length,1);assert.match(f.content(),/得到一封信/);
});
test('source-aware compression survives new turns and unfolds safely after source deletion',()=>{
 const f=fixture();f.turn('接管委托');f.turn('收到报酬');const keys=f.get().rows.map(r=>r.key);
 f.edit({kind:'compress',groups:[{text:'接管委托并收到报酬。',sources:keys}]});
 assert.match(f.content(),/接管委托并收到报酬/);f.turn('答应代管信件');assert.match(f.content(),/接管委托并收到报酬/);
 f.chat.splice(1);f.p.reconcileMemory('A',true);
 assert.match(f.content(),/接管委托/);assert(!f.content().includes('收到报酬'));assert(!f.content().includes('代管信件'));
});
test('invalid or incomplete compression never changes persisted memory',()=>{
 const f=fixture();f.turn('保留承诺');f.turn('获得物品');const before=JSON.stringify(f.get());
 assert.throws(()=>f.edit({kind:'compress',groups:[{text:'漏掉物品',sources:[f.get().rows[0].key]}]}),/遗漏来源/);
 assert.equal(JSON.stringify(f.get()),before);
});
test('clearing Black Snake updates current profile and deleting its proof reverts it',()=>{
 const f=fixture();f.turn('塔露拉已经清理黑蛇。',[{from:'目前受黑蛇影响。',to:'曾受黑蛇影响，现已清理。',evidence:'塔露拉已经清理黑蛇。'}]);
 assert.match(f.content(),/现已清理/);assert(!f.content().includes('目前受黑蛇影响'));
 f.chat.splice(0);f.p.reconcileMemory('A',true);assert.match(f.content(),/目前受黑蛇影响/);assert(!f.content().includes('现已清理'));
});
test('a claim absent from visible reply cannot rewrite a profile',()=>{
 const f=fixture();f.turn('她说还不能确定。',[{from:'目前受黑蛇影响。',to:'现在已经清理。',evidence:'塔露拉已经清理黑蛇。'}]);
 assert.match(f.content(),/目前受黑蛇影响/);
});
test('manual lock prevents subsequent automatic profile rewriting',()=>{
 const f=fixture();f.edit({kind:'profile',content:f.get().content});
 f.turn('塔露拉已经清理黑蛇。',[{from:'目前受黑蛇影响。',to:'现已清理。',evidence:'塔露拉已经清理黑蛇。'}]);
 assert.match(f.content(),/目前受黑蛇影响/);
});
test('stale compression and undo after new facts cannot replace newer memory',()=>{
 const f=fixture();f.turn('第一件事');const old=f.get();f.edit({kind:'add',text:'手动约定'});f.turn('第二件事');
 assert.throws(()=>f.p.editIndependent('A','tal',{kind:'compress',groups:[{text:'旧结果',sources:old.rows.map(r=>r.key)}]},old.stamp),/资料已变化/);
 assert.throws(()=>f.edit({kind:'undo'}),/新的记忆/);assert.match(f.content(),/第二件事/);
});
test('compression timeout/HTTP failure keeps original record and exposes no implicit provider fallback',async()=>{
 const f=fixture();f.turn('记得早期约定');const before=f.content(),previous=global.fetch;
 let calls=0;global.fetch=async()=>{calls++;return{ok:false,status:503};};
 try{await assert.rejects(f.p.compressIndependent(f.get(),{url:'https://invalid.test',model:'explicit-model',key:'fixture-secret'}),/503/);}
 finally{global.fetch=previous;}
 assert.equal(calls,1);assert.equal(f.content(),before);
});
test('one save writes the profile, edited memories and deletions together',()=>{
 const f=fixture();f.turn('第一件事');f.turn('第二件事');f.turn('第三件事');
 const rows=f.get().rows;
 f.edit({kind:'save',content:'玩家改过的当前资料',locked:true,rows:[{key:rows[0].key,text:'改后的第一件'}],deleted:[rows[2].key]});
 assert.match(f.content(),/玩家改过的当前资料/);
 assert.match(f.content(),/改后的第一件/);
 assert.match(f.content(),/第二件事/);
 assert.doesNotMatch(f.content(),/第三件事/);
 assert.equal(f.get().profile_locked,true);
});
test('range compression merges only the chosen memories',()=>{
 const f=fixture();f.turn('第一条');f.turn('第二条');f.turn('第三条');f.turn('第四条');
 const keys=f.get().rows.map(r=>r.key);
 f.edit({kind:'compress-range',keys:keys.slice(1,3),groups:[{text:'第二和第三合并。',sources:keys.slice(1,3)}]});
 const text=f.content();
 assert.match(text,/第一条/);
 assert.match(text,/第二和第三合并/);
 assert.match(text,/第四条/);
 assert.doesNotMatch(text,/第二条/);
 assert.doesNotMatch(text,/第三条/);
 const group=f.get().compression.groups[0];
 f.edit({kind:'save',merges:[{text:'改过的合并句。',sources:group.sources}]});
 assert.match(f.content(),/改过的合并句/);
 assert.doesNotMatch(f.content(),/第二和第三合并/);
 assert.match(f.content(),/第一条/);
});
test('a range result that skips a selected memory or cites one outside it is rejected',()=>{
 const f=fixture();f.turn('第一条');f.turn('第二条');f.turn('第三条');
 const keys=f.get().rows.map(r=>r.key),before=f.content();
 assert.throws(()=>f.edit({kind:'compress-range',keys:keys.slice(0,2),groups:[{text:'只写了第一条',sources:[keys[0]]}]}),/没有全部进入/);
 assert.throws(()=>f.edit({kind:'compress-range',keys:[keys[0]],groups:[{text:'带上第三条',sources:[keys[0],keys[2]]}]}),/对不上/);
 assert.equal(f.content(),before);
});
test('editing a selected response withdraws its old memory before the next prompt',()=>{
 const f=fixture();f.turn('交出秘密信件');f.chat[0].mes='改成没有交出信件';
 f.p.independentMemoryPrompt('A');assert.equal(f.get().rows.length,0);
});

test('deleting a middle message keeps surviving facts attached to their source IDs',()=>{
 const f=fixture();f.turn('第一封信');f.turn('已经离开的错误分支');f.turn('第二封信');
 f.chat.splice(1,1);f.p.reconcileMemory('A',true);
 assert.equal(f.get().rows.length,2);assert.match(f.content(),/第二封信/);assert(!f.content().includes('错误分支'));
});
