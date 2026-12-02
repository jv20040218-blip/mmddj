const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../extensions/arknights-copy-worldbook/core/plugin.js');
test('30 long source IDs are replaced on the wire and mapped back exactly',async()=>{
 const plugin=F.createCopyWorldbookPlugin(F.createMemoryHost());
 const rows=Array.from({length:30},(_,i)=>({key:'chat-A|source:long-stable-source-identifier-'+i+'|branch:0|swipe:0',sections:{'经历':'第'+i+'条独立事实'}}));
 const previous=global.fetch;let sent,calls=0;
 global.fetch=async(url,init)=>{calls++;sent=JSON.parse(init.body);const input=JSON.parse(sent.messages[1].content);return{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({groups:[{text:'合并后的有效经历',sources:input.facts.map(x=>x.key)}]})}}]})};};
 try{const result=await plugin.compressIndependent({content:'经历：简练的角色经历。',rows},{backend:true});
 assert.deepEqual(result.groups[0].sources,rows.map(r=>r.key));assert.equal(calls,1);
 assert(!JSON.stringify(sent).includes('long-stable-source-identifier'));assert.equal(JSON.parse(sent.messages[1].content).facts.length,30);
 }finally{global.fetch=previous;}
});
test('an invalid compact source ID is rejected without writing to the worldbook',async()=>{
 const host=F.createMemoryHost(),plugin=F.createCopyWorldbookPlugin(host),previous=global.fetch;
 global.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"groups":[{"text":"错误来源","sources":["m999"]}]}'}}]})});
 try{await assert.rejects(plugin.compressIndependent({content:'资料',rows:[{key:'source-one',sections:{'经历':'确实发生'}}]},{backend:true}),/未知来源/);assert.equal(host.metrics.base_writes,0);}
 finally{global.fetch=previous;}
});
