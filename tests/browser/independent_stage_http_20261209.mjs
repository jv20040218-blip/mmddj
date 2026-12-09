// Live assets, isolated synthetic chat. No production generation or player data writes.
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),pack=path.dirname(repo);
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const credentials=JSON.parse((await fs.readFile(path.join(pack,'06_私密交接包/01_当前连接凭据/连接凭据.json'),'utf8')).replace(/^\uFEFF/,''));
const st=credentials.server.sillytavern,base=st.url.replace(/\/$/,''),prefix='/scripts/extensions/third-party/mmddj/';
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const context=await browser.newContext({httpCredentials:{username:st.user,password:st.password}});const hashes={};
 const files=['index.js','runtime-v1.9.7.mjs','release.json',...(await fs.readdir(path.join(repo,'extensions/ark-independent-stage'))).map(n=>'extensions/ark-independent-stage/'+n)];
 for(const name of files){const r=await context.request.get(base+prefix+name,{timeout:30000});assert.equal(r.status(),200,name);const local=await fs.readFile(path.join(repo,name));const hash=b=>createHash('sha256').update(b).digest('hex');assert.equal(hash(await r.body()),hash(local),name);hashes[name]=hash(local);}
 let writes=0;await context.route('**/api/**',r=>{if(r.request().method()==='POST')writes++;return r.abort();});
 await context.route(/^https:\/\/(?!115\.159\.143\.215)/,r=>r.abort());
 await context.addInitScript(()=>{const bus={on(){},off(){},removeListener(){}};window.__ARK_STAGE_BRIDGE__={mode:'player',send:async()=>{},reroll:async()=>{},getContext:data=>({characterId:0,characters:[{avatar:'isolated.png',data:{name:'隔离检查',extensions:{story_stage:data},character_book:{entries:[]}}}],chatId:'isolated',getCurrentChatId:()=> 'isolated',groupId:null,eventSource:bus,extensionSettings:{},saveSettingsDebounced(){},name1:'玩家',name2:'角色',substituteParams:s=>String(s),chat:[{is_user:false,name:'角色',mes:'<story>\n@章节 隔离检查\n旁白：这是只读测试消息。\n</story>'}]})};});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+prefix+'extensions/ark-independent-stage/stage.html');await page.locator('.ss-player').waitFor({state:'visible',timeout:20000});
 assert.equal(writes,0);assert.equal(errors.length,0,errors.join('\n'));
 const report={http_hash_checks:files.length,hashes,live_player_opens:true,api_writes:0,real_model_calls:0,real_tablet:false,scope:'live static assets and isolated synthetic chat; not player session'};
 await fs.writeFile(path.join(pack,'08_运维与验收/当前版本核验/stage_v2_20261209/http_browser.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({http_hash_checks:files.length,live_player_opens:true,api_writes:0}));
}finally{await browser.close();}
