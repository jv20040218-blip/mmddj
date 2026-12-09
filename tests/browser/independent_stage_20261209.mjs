import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
let apiWrites=0;
const server=http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(req.method==='POST'){apiWrites++;res.statusCode=400;res.end();return;}
 if(pathname==='/'){
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="extensions_settings2"></div><textarea id="send_textarea"></textarea><button id="send_but">发送</button><script type="module">
 const handlers=new Map();window.emit=(n,...a)=>{for(const f of handlers.get(n)||[])f(...a)};
 const c={characterId:0,characters:[{avatar:'test.png',data:{name:'明日方舟',extensions:{},character_book:{entries:[]}}}],chatId:'test',chatMetadata:{},onlineStatus:'connected',extensionSettings:{},name1:'玩家',name2:'明日方舟',
 chat:[{is_user:false,name:'明日方舟',mes:'原开局，不得替换'},{is_user:true,name:'玩家',mes:'测试'},{is_user:false,name:'阿米娅',mes:'<story>\n@章节 测试\n@地点 罗德岛舰桥\n@登场 阿米娅\n阿米娅：博士，欢迎回来。\n旁白：舰桥的灯光亮了起来。\n</story>'}],
 eventTypes:Object.fromEntries(['GENERATION_ENDED','GENERATION_STOPPED','CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_DELETED'].map(k=>[k,k])),
 eventSource:{on(n,f){handlers.set(n,[...(handlers.get(n)||[]),f])},off(n,f){handlers.set(n,(handlers.get(n)||[]).filter(x=>x!==f))},removeListener(n,f){this.off(n,f)}},setExtensionPrompt(key,value){window.prompts??={original:'keep'};prompts[key]=value;},saveSettingsDebounced(){},getCurrentChatId(){return 'test'},generate:async(type)=>{window.generations=(window.generations||0)+1;window.generationType=type;}};
 window.fixture=c;window.SillyTavern={getContext:()=>c};window.before=JSON.stringify(c.chat);document.querySelector('#send_but').onclick=()=>{c.chat.push({is_user:true,mes:document.querySelector('#send_textarea').value});document.querySelector('#send_textarea').value='';setTimeout(()=>emit('GENERATION_ENDED'),30)};
 await import('/extensions/ark-independent-stage/index.js');window.ready=true;</script>`);return;
 }
 try{const file=path.join(repo,pathname);res.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.json')?'application/json':'application/javascript');res.end(await fs.readFile(file));}catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const checks=[];
try{
 const context=await browser.newContext();await context.route(/^https:\/\//,r=>r.abort());
 const page=await context.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().includes('Failed to load resource'))console.log(msg.text());});
 await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>window.ready);
 const loaded=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>r.name));
 assert.ok(!loaded.some(n=>n.endsWith('player.js')||n.endsWith('portrait-catalog.json')));checks.push('heavy assets are lazy');
 await page.locator('#ark-independent-stage-settings summary').click();
 await page.locator('[data-format-mode]').check();assert.ok(await page.evaluate(()=>prompts.ark_independent_stage_format.includes('<story>')&&prompts.original==='keep'));await page.locator('[data-format-mode]').uncheck();assert.equal(await page.evaluate(()=>prompts.ark_independent_stage_format),'');checks.push('format mode is opt-in and only owns its prompt');
 await page.getByRole('button',{name:'打开剧情播放器',exact:true}).click();
 const frame=page.frameLocator('iframe[title="独立剧情演出"]');
 await frame.locator('.ss-player').waitFor({state:'visible',timeout:15000});
 checks.push('independent player opens');
 assert.ok((await frame.locator('.ss-player').innerText()).includes('欢迎回来'));checks.push('story dialogue is readable');
 assert.equal(await page.evaluate(()=>JSON.stringify(fixture.chat)===before),true);assert.equal(apiWrites,0);checks.push('opening does not change chats/cards/worldbooks');
 await page.screenshot({path:path.join(repo,'tests/browser/independent_stage_1280.png')});
 await page.getByRole('button',{name:'返回酒馆',exact:true}).click();
 await page.getByRole('button',{name:'行动名片／开局生成器',exact:true}).click();
 await frame.locator('.ss-starter').waitFor({state:'visible',timeout:15000});checks.push('starter opens separately');
 await page.locator('#send_textarea').evaluate(e=>e.value='existing draft');
 const draft=await page.locator('iframe').evaluate(async f=>{try{await f.contentWindow.__ARK_STAGE_BRIDGE__.send('new');return false;}catch(e){return e.message.includes('草稿')}});assert.ok(draft);checks.push('existing input draft is preserved');
 await page.locator('#send_textarea').evaluate(e=>e.value='');
 await page.locator('iframe').evaluate(f=>f.contentWindow.__ARK_STAGE_BRIDGE__.send('用户确认的开局'));
 assert.equal(await page.evaluate(()=>fixture.chat.at(-1).mes),'用户确认的开局');assert.equal(await page.evaluate(()=>JSON.stringify(fixture.chat.slice(0,3))===before),true);checks.push('starter uses native send and only appends');
 await page.evaluate(()=>fixture.chat.push({is_user:false,mes:'模拟回复'}));await page.locator('iframe').evaluate(f=>f.contentWindow.__ARK_STAGE_BRIDGE__.reroll());assert.equal(await page.evaluate(()=>generationType),'swipe');checks.push('reroll uses native swipe without deleting history');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(repo,'tests/browser/independent_stage_390.png')});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));checks.push('mobile host fits');
 await page.getByRole('button',{name:'返回酒馆',exact:true}).click();
 await page.getByRole('button',{name:'背景与声音',exact:true}).click();await frame.locator('.ss-music').waitFor({state:'visible',timeout:15000});checks.push('audio catalog opens separately');
 await page.getByRole('button',{name:'返回酒馆',exact:true}).click();assert.equal(await page.locator('iframe').count(),0);checks.push('close disposes frame and audio');
 assert.equal(errors.length,0,errors.join('\n'));
 const result={checks,apiWrites,errors,realModel:false,realTablet:false};await fs.writeFile(path.join(repo,'tests/browser/independent_stage_result_20261209.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}catch(e){console.log('FAIL',e.message);console.log('FRAME',await(await browser.contexts()[0].pages()[0]).frames().at(-1).locator('body').innerText().catch(()=>''));throw e;}
finally{await browser.close();await new Promise(r=>server.close(r));}
