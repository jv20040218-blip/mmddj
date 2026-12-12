import http from 'node:http';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRepositoryPortraitMapping} from '../../extensions/ark-independent-stage/portrait-engine.mjs';
import {formLabel,resolveForm,savedPoses} from '../../extensions/ark-independent-stage/portraits.mjs';
const root=new URL('../../extensions/ark-independent-stage/',import.meta.url);
const json=async name=>JSON.parse(await fs.readFile(new URL(name,root),'utf8'));
const map=createRepositoryPortraitMapping(await json('portrait-catalog.json'));
const {portraits}=await json('stage-data.json');
const sample={name:'塔露拉',base_form_label:'[角色]:塔露拉(斗士)',current_form:'独立记忆',default_form:'黑蛇'};
assert.equal(formLabel(sample),'斗士');
assert.equal(resolveForm(map,portraits,sample).selected.pose.id,'char_011_talula_1');
assert.equal(resolveForm(map,portraits,sample,true).selected.pose.id,'avg_npc_078');
assert.equal(savedPoses(map,portraits,[{...sample,base_form_label:'幼年'}]).char_4247_oxi,null);
assert.equal(savedPoses(map,portraits,[{name:'拉芙希妮',current_form:'幼龙'}]).char_261_sddrag,'avg_npc_1684_1$1');
assert.equal(savedPoses(map,portraits,[{name:'苇草',current_form:'焰影'}]).char_261_sddrag,'avg_1020_reed2_1$1');
assert.equal(resolveForm(map,portraits,{name:'不存在的测试人员'}),null);
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const requests=[],writes=[];
const server=http.createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname.slice(1);
 if(req.method!=='GET')writes.push(req.method);
 requests.push(path);
 if(!path){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><body><div id="extensions_settings2"></div>');return;}
 try{
  if(!/^[a-z.-]+$/u.test(path))throw Error();
  const file=await fs.readFile(new URL(path,root));
  res.setHeader('Content-Type',path.endsWith('.html')?'text/html':path.endsWith('.json')?'application/json':'application/javascript');res.end(file);
 }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const page=await browser.newPage({viewport:{width:768,height:1024},hasTouch:true});
 page.setDefaultTimeout(5000);
 await page.route(/^https:/,r=>r.abort());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(async()=>{
  const handlers=new Map();
  const bus={
   on(k,fn){if(!handlers.has(k))handlers.set(k,new Set());handlers.get(k).add(fn);},
   off(k,fn){handlers.get(k)?.delete(fn);},emit(k){for(const fn of handlers.get(k)||[])fn();}
  };
  window.listenerCount=()=>[...handlers.values()].reduce((n,set)=>n+set.size,0);
  const chat=Array.from({length:500},(_,i)=>({is_user:false,mes:'<story>\n@登场 拉芙希妮\n拉芙希妮：第'+i+'楼。\n</story>'}));
  const c=window.fixture={characterId:0,characters:[{avatar:'demo.png',data:{name:'明日方舟',extensions:{},character_book:{entries:[]}}}],chatId:'first',chat,extensionSettings:{},name1:'玩家',name2:'明日方舟',onlineStatus:'connected',eventSource:bus,
   eventTypes:{CHAT_CHANGED:'CHAT_CHANGED',MESSAGE_UPDATED:'MESSAGE_UPDATED',MESSAGE_RECEIVED:'MESSAGE_RECEIVED'},setExtensionPrompt(k,v){window.format=v;},saveSettingsDebounced(){}};
  window.SillyTavern={getContext:()=>c};
  window.formReads=0;window.period='幼龙';
  window.__ARK_COPY_WORLDBOOK__={manager:{listPortraitForms(){window.formReads++;return {ok:true,characters:[{name:'拉芙希妮',base_form_label:window.period,current_form:'独立记忆'}]};}}};
  window.before=JSON.stringify(chat);
  await import('/index.js');
 });
 const count=()=>page.evaluate(()=>window.listenerCount());
 const base=await count();
 assert.equal(await page.evaluate(()=>Object.keys(fixture.extensionSettings).length),0);
 assert.equal(await page.evaluate(()=>window.formReads),0);
 assert.equal(requests.some(p=>/player|portrait|stage-data/u.test(p)),false);
 await page.locator('summary').click();
 const open=async text=>{await page.getByRole('button',{name:text,exact:true}).click();await frame.locator('.ss-player').waitFor({state:'visible',timeout:10000});};
 const close=async()=>{await page.getByRole('button',{name:'返回酒馆'}).click();assert.equal(await count(),base);};
 const frame=page.frameLocator('iframe');
 await open('打开剧情播放器');
 const cast=frame.locator('[data-cast]').first();
 await cast.waitFor({state:'attached'});
 const currentCast=()=>cast.getAttribute('data-cast');
 assert.match(await currentCast(),/1684/u);
 assert.equal(await frame.locator('.ss-mus-row').count(),0);
 assert.equal(await frame.locator('.ss-player').evaluate(e=>e.getBoundingClientRect().x),0);
 assert.equal(await page.evaluate(()=>window.formReads),1);
 assert.equal(requests.includes('portrait-catalog.json'),false);
 assert.equal(await page.evaluate(()=>{const b=document.querySelector('iframe').contentWindow.__ARK_STAGE_BRIDGE__;return b.getContext().chat===b.getContext().chat&&b.getContext().chat!==fixture.chat;}),true);
 await page.evaluate(()=>{window.period='焰影';fixture.eventSource.emit('MESSAGE_UPDATED');fixture.eventSource.emit('MESSAGE_UPDATED');});
 await frame.locator('[data-cast*="1020"]').first().waitFor({state:'attached',timeout:4000});
 assert.equal(await page.evaluate(()=>window.formReads),2);
 await frame.locator('.ss-bar [data-action=history]').click();
 await frame.locator('.ss-history-picker').selectOption('25');
 await frame.locator('[data-cast*="226_weed"]').first().waitFor({state:'attached',timeout:3000});
 assert.equal(await page.evaluate(()=>window.formReads),2);
 await close();
 await page.setViewportSize({width:390,height:844});
 await open('背景与声音');
 const music=frame.locator('.ss-music');
 await music.waitFor({state:'visible'});
 assert.equal(await music.locator('.ss-mus-row').count(),40);
 await music.locator('.ark-mus-more').click();
 assert.equal(await music.locator('.ss-mus-row').count(),80);
 await music.locator('.ss-mus-search').fill('xyz无此曲目');
 assert.match(await music.innerText(),/没有匹配/u);
 await music.locator('.ss-mus-search').fill('');
 assert.equal(await music.locator('.ss-mus-row').count(),40);
 assert.ok(await page.locator('iframe').evaluate(f=>f.getBoundingClientRect().bottom<=window.innerHeight));
 await close();
 await open('立绘与表情');
 await frame.locator('.ak-rel-root').waitFor({state:'visible',timeout:5000});
 await frame.locator('[data-rel-tab=list]').click();
 await frame.locator('.ak-rel-search').fill('苇草');
 await frame.locator('.ak-rel-list').getByText('拉芙希妮',{exact:true}).first().waitFor({state:'attached',timeout:3000});
 await page.evaluate(()=>{fixture.chatId='second';fixture.eventSource.emit('CHAT_CHANGED');});
 assert.equal(await page.locator('iframe').count(),0);
 assert.equal(await count(),base);
 assert.equal(await page.evaluate(()=>JSON.stringify(fixture.chat)===before),true);
 assert.deepEqual(writes,[]);
 assert.deepEqual(errors,[]);
 console.log('OK: portrait periods, aliases, 500 floors, fresh selection, lazy audio, tablet and phone widths, event disposal and unchanged chat');
}finally{await browser.close();await new Promise(r=>server.close(r));}
