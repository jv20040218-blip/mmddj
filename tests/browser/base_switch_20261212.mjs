import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const live=process.env.ARK_TEST_LIVE==='1',options={viewport:{width:390,height:844}};let st;
 if(live){st=JSON.parse((await fs.readFile(path.join(repo,'../06_私密交接包/01_当前连接凭据/连接凭据.json'),'utf8')).replace(/^\uFEFF/,'')).server.sillytavern;options.httpCredentials={username:st.user,password:st.password};}
 const context=await browser.newContext(options),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 let core=await fs.readFile(path.join(repo,'extensions/arknights-copy-worldbook/core.bundle.js'),'utf8'),ui=await fs.readFile(path.join(repo,'maintenance/runtime-src/ui/CharacterBookPanel.js'),'utf8');
 if(live){
  const prefix=st.url.replace(/\/$/,'')+'/scripts/extensions/third-party/';
  const [c,r]=await Promise.all(['arknights-copy-worldbook/core.bundle.js','mmddj/runtime-v1.9.7.mjs'].map(n=>context.request.get(prefix+n,{timeout:120000,headers:{'Accept-Encoding':'identity'}})));assert.equal(c.status(),200);assert.equal(r.status(),200);
  const runtime=await r.text(),marker='__def("ui/CharacterBookPanel",function(module,exports,require){\n',start=runtime.indexOf(marker),end=runtime.indexOf('\n});',start+marker.length);assert(start>=0&&end>start);
  const served=await c.text(),servedUi=runtime.slice(start+marker.length,end);assert.equal(served,core);assert.equal(servedUi.replace(/\r\n/g,'\n'),ui.replace(/\r\n/g,'\n'));core=served;ui=servedUi;
 }
 await page.setContent('<meta charset="utf-8"><style>html,body,#host{margin:0;height:100%;}</style><div id="host"></div>');
 await page.addScriptTag({content:core});
 await page.addScriptTag({content:ui});
 await page.evaluate(async()=>{
  const base={entries:{1:{uid:1,comment:'[角色]:塔露拉(幼年)',content:'幼年档案',key:['塔露拉'],disable:false},2:{uid:2,comment:'[角色]:塔露拉(斗士)',content:'斗士档案',key:['塔露拉'],disable:false}}};
  const books=new Map(),metadata={},ctx={characterId:0,characters:[{avatar:'test.png',data:{extensions:{world:'master'}}}],getCurrentChatId:()=> 'isolated',chatMetadata:metadata,chat:[]};
  const root={SillyTavern:{getContext:()=>ctx}},io={baseline:async()=>structuredClone(base),live:async()=>structuredClone(base),read:async n=>structuredClone(books.get(n)),write:async(n,v)=>books.set(n,structuredClone(v)),saveChat:async()=>{}};
  const host=__ARK_CWB_NATIVE_HOST__.createNativeHost(root,{io}),plugin=__ARK_COPY_WORLDBOOK_FACTORY__.createCopyWorldbookPlugin(host),manager=__ARK_CWB_MANAGER__.createManager(plugin,host);
  manager.setData({data_version:'test',actors:{actors:[]},routes:{routes:[]}});await manager.openCurrent('isolated');
  const {character_id:id}=await manager.createIndependent('塔露拉',undefined,'1');
  await manager.editMemory(id,{kind:'save',add:'她记得此前与玩家同行的每个约定。',affinity:61},manager.memoryDetails(id).stamp);
  const get=()=>plugin.loadSidecar('isolated').characters[id];window.testCase={manager,plugin,id,books,metadata,get,before:structuredClone(get())};
  __ARK_UI_CHARACTERBOOKPANEL__.mountCharacterBookPanel(document.querySelector('#host'),{state:manager});
 });
 await page.locator('.ark-cb-card').click();await page.locator('.ark-cb-form[data-form="2"]').click();
 assert(await page.getByRole('dialog').getByText(/逐条记忆、合并经历和好感度会保留/).count());
 await page.screenshot({path:path.join(repo,'tests/browser/base_switch_390_20261212.png')});
 await page.getByRole('button',{name:'更换基础档案并保留记忆',exact:true}).click();
 await page.waitForFunction(()=>testCase.get().memory_base_form.form_id==='2');
 await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
 const result=await page.evaluate(()=>{
  const {before,get,manager,id}=testCase,after=get(),d=manager.memoryDetails(id);
  return {profile:d.content,affinity:d.affinity,base:d.base_form.form_id,stableEntry:before.clone_uid===after.clone_uid,
   sameMemories:JSON.stringify(before.memory_contributions)===JSON.stringify(after.memory_contributions),
   noOverflow:document.documentElement.scrollWidth<=390,visibleSuccess:document.querySelector('.ark-cb-ok')?.textContent};
 });
 assert.equal(result.profile,'斗士档案');assert.equal(result.affinity,61);assert.equal(result.base,'2');assert(result.stableEntry&&result.sameMemories&&result.noOverflow);assert.match(result.visibleSuccess,/已保留/);assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(repo,'tests/browser/base_switch_result_20261212'+(live?'_live':'')+'.json'),JSON.stringify({checks:9,result,errors,live_assets:live,real_model:false,real_tablet:false},null,2));
 console.log(JSON.stringify({checks:9,passed:9,live_assets:live,scope:'real bundle, real manager and real UI in isolated browser'}));
}catch(e){console.error('Base switch browser check failed: '+e.name);process.exitCode=1;}finally{await browser.close();}
