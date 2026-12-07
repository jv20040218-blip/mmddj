const test=require('node:test'),assert=require('node:assert/strict');
const Names=require('../extensions/arknights-copy-worldbook/core/character_names');
const F=require('../extensions/arknights-copy-worldbook/core/plugin');
const {buildIndexes}=require('../maintenance/runtime-src/core/data');
const {buildCatalog}=require('../extensions/arknights-copy-worldbook/core/manager_bridge');
const {makePortraitResolver}=require('../maintenance/runtime-src/ui/CharacterBookPanel');
test('data projection changes names, preserves IDs, original data and nickname lookup',()=>{
 const raw={actors:{actors:[{actor_id:'char_310',canonical_name:'苇草',aliases:['苇草'],states:[{entry_id:72,label:'本格'}]}],generic_actors:[{actor_id:'spk',canonical_name:'拉芙希妮',aliases:[],states:[]}]}};
 raw.routes={routes:[{route_id:'reed-route',display_label:'苇草线'}]};
 const before=JSON.stringify(raw),d=buildIndexes(raw);
 assert.equal(d.routeById['reed-route'].display_label,'拉芙希妮线');
 assert.equal(d.actorById.char_310.canonical_name,'拉芙希妮');
 assert.equal(d.nameIndex['苇草'],'char_310');assert.equal(d.nameIndex['拉芙希妮'],'char_310');
 assert.equal(JSON.stringify(raw),before);
});
test('native and runtime catalogs keep one matching record and the existing form IDs',()=>{
 const data={actors:{actors:[{actor_id:'char_310',canonical_name:'苇草',states:[{entry_id:72,label:'本格'}]},{actor_id:'spk',canonical_name:'拉芙希妮',states:[]}]}};
 const entries=[{uid:72,comment:'[角色]:苇草',content:'原始正文',key:['苇草'],disable:false}];
 const catalog=buildCatalog(data,entries);
 assert.equal(catalog.length,1);assert.equal(catalog[0].actor_id,'char_310');assert.equal(catalog[0].canonical_name,'拉芙希妮');
 assert.equal(catalog[0].forms[0].form_id,'72');
 assert.equal(buildCatalog(null,entries)[0].canonical_name,'拉芙希妮');
});
test('old archive migration retains exact affinities, source hashes and memories',()=>{
 const p=F.createCopyWorldbookPlugin(F.createMemoryHost());p.enableCloneMode('A');
 p.createIndependentMemory('A',{character_id:'char_310',canonical_name:'拉芙希妮'},{content:'原资料苇草',keys:['苇草']},[]);
 const store=p.loadSidecar('A'),rec=store.characters.char_310;
 rec.canonical_name='苇草';rec.user_affinity={one:{delta:5,active:true,hash:'proof'}};
 rec.affinity_base={value:42,covered:{one:'proof'}};rec.memory_contributions={legacy:{active:true,message_id:75,source_hash:'unchanged',sections:{'经历':'苇草保留了约定'}}};
 store.manual={'苇草':{locked:true}};
 const affinity=JSON.stringify([rec.user_affinity,rec.affinity_base]),memory=JSON.stringify(rec.memory_contributions);
 p.host.writeSidecar('A',store);p.onChatChanged('A');
 const after=p.loadSidecar('A').characters.char_310;
 assert.equal(after.canonical_name,'拉芙希妮');assert.equal(p.affinityScore(after),42);
 assert.equal(JSON.stringify([after.user_affinity,after.affinity_base]),affinity);
 assert.equal(JSON.stringify(after.memory_contributions),memory);
 assert(p.independentMemoryPrompt('A').includes('拉芙希妮'));
 assert(p.compileBook('A').entries.some(e=>e.comment==='[克隆角色]:拉芙希妮'));
 assert.equal(Names.migrateStore(p.loadSidecar('A')),false);
});
test('portrait resolution uses the existing actor ID when its canonical display name changes',()=>{
 const resolve=makePortraitResolver({portraits:[{actor_id:'char_310',canonical_name:'苇草',image_url:'https://example.test/image.png',variant:'默认'}]});
 assert.equal(resolve({actor_id:'char_310',canonical_name:'拉芙希妮',name:'拉芙希妮'},true).url,'https://example.test/image.png');
});

test('visible old-name memory lines are ingested into the renamed stable character',()=>{
 const p=F.createCopyWorldbookPlugin(F.createMemoryHost());p.enableCloneMode('A');
 p.createIndependentMemory('A',{character_id:'char_310',canonical_name:'苇草'},{content:'原始资料',keys:['苇草']},[]);
 const result=p.onVisibleGenerationComplete('A',{messageId:1,rawText:'角色记忆｜苇草：约定未变。'});
 assert.equal(result.changed,1);
 assert.equal(p.memoryDetails('A','char_310').rows[0].sections['经历'],'约定未变。');
});
