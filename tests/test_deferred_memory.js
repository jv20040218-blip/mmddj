const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../extensions/arknights-copy-worldbook/core/plugin.js');
function fixture(){
 const messages=[],host=F.createMemoryHost();host.identity=()=>({chat:'A',context:{chat:messages}});
 const p=F.createCopyWorldbookPlugin(host);p.enableCloneMode('A');p.createIndependentMemory('A',{character_id:'tal',canonical_name:'塔露拉'},{content:'备注：\n人物资料',keys:['塔露拉']},[]);
 function reply(index,memory){const raw='本轮实际发生的对话。<ark_turn>'+JSON.stringify({memory_updates:memory?[{character_id:'tal',memory}]:[]})+'</ark_turn>';messages[index]={mes:raw,is_user:false,swipe_id:0};return p.onVisibleGenerationComplete('A',{rawText:raw,messageId:index,source:'visible',swipeId:0,branchId:0});}
 return{p,messages,reply,details:()=>p.memoryDetails('A','tal')};
}
test('75 waits,77 commits75,and79 commits77',()=>{const f=fixture();f.reply(75,'答应代管信件');assert.equal(f.details().rows.length,0);f.reply(77,'确认信件完好');assert.deepEqual(f.details().rows.map(r=>r.sections['经历']),['答应代管信件']);f.reply(79,'约定明天归还');assert.deepEqual(f.details().rows.map(r=>r.sections['经历']),['答应代管信件','确认信件完好']);});
test('user input and a failed generation cannot advance pending memory',()=>{const f=fixture();f.reply(75,'保留一项约定');f.messages[76]={is_user:true,mes:'追问约定'};f.p.reconcileMemory('A');assert.equal(f.details().rows.length,0);f.p.onVisibleGenerationComplete('A',{source:'internal',messageId:77,rawText:'内部调用'});assert.equal(f.details().rows.length,0);});
test('deleting77 returns75 to pending and removes77 own source',()=>{const f=fixture();f.reply(75,'保留约定');f.reply(77,'交出信件');assert.equal(f.details().rows.length,1);f.messages.splice(77);f.p.reconcileMemory('A',true);assert.equal(f.details().rows.length,0);f.reply(77,null);assert.equal(f.details().rows.length,1);assert.equal(f.details().rows[0].sections['经历'],'保留约定');});
test('editing75 withdraws its queued memory instead of reviving it at77',()=>{const f=fixture();f.reply(75,'原先的约定');f.messages[75].mes='编辑后没有此约定';f.p.reconcileMemory('A');f.reply(77,null);assert.equal(f.details().rows.length,0);});
test('refining75 before77 does not commit early',()=>{const f=fixture();f.reply(75,'长'.repeat(31));let d=f.details();assert.equal(d.pending.length,1);f.p.editIndependent('A','tal',{kind:'shorten',updates:[{key:d.pending[0].key,text:'精简后的真实约定'}]},d.stamp);assert.equal(f.details().rows.length,0);f.reply(77,null);assert.equal(f.details().rows.length,1);});
test('refining75 after77 commits only the verified short version',()=>{const f=fixture();f.reply(75,'长'.repeat(31));f.reply(77,null);let d=f.details();assert.equal(d.rows.length,0);f.p.editIndependent('A','tal',{kind:'shorten',updates:[{key:d.pending[0].key,text:'30字内短记忆'}]},d.stamp);assert.equal(f.details().rows.length,1);});
