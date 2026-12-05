'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),codec=require('./png_card.cjs');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const rt=path.join(root,'runtime-v1.9.7.mjs');let text=fs.readFileSync(rt,'utf8');
const ids=['ui/CharacterBookPanel','adapter/protocol','adapter/index','adapter/rules'];
for(const id of ids){
 // Locate using string anchors to avoid interpreting module code as a replacement.
 const marker='__def('+JSON.stringify(id)+',function(module,exports,require){\n';
 const start=text.indexOf(marker),end=text.indexOf('\n});',start+marker.length);
 if(start<0||end<0||text.indexOf(marker,start+1)>=0)throw Error('module anchor mismatch '+id);
 const body=fs.readFileSync(path.join(root,'maintenance/runtime-src',id+'.js'),'utf8').replace(/\r\n/g,'\n');
 text=text.slice(0,start)+marker+body+'\n});'+text.slice(end+4);
}
text=text.replace(/\s*globalThis\.__ARK_STORY_BUILD__="[a-f0-9]+";/g,'').trimEnd();
const build=sha(text).slice(0,12);text+='\nglobalThis.__ARK_STORY_BUILD__='+JSON.stringify(build)+';\n';
fs.writeFileSync(rt,text);
const cardPath=path.join(root,'cards/ark-story-v1.9.7.png'),original=codec.readCard(cardPath),card=structuredClone(original.card);
const scripts=card.data.extensions.tavern_helper.scripts,script=scripts.find(s=>String(s.name).startsWith('ARK_UI'));
if(!script)throw Error('ARK_UI missing');
const oldScript=script.content;script.content=text;
const rules=require('../maintenance/runtime-src/adapter/rules');
const entry=card.data.character_book.entries.find(e=>(e.comment||e.name)===rules.RULES_ENTRY_NAME);
if(!entry)throw Error('rules entry missing');
const oldRules=entry.content;entry.content=rules.RULES_CONTENT;
const restored=structuredClone(card);restored.data.extensions.tavern_helper.scripts.find(s=>String(s.name).startsWith('ARK_UI')).content=oldScript;
restored.data.character_book.entries.find(e=>(e.comment||e.name)===rules.RULES_ENTRY_NAME).content=oldRules;
if(JSON.stringify(restored)!==JSON.stringify(original.card))throw Error('card scope mismatch');
const png=codec.writeCard(original.buffer,original.chunk,card,cardPath);
const rel=JSON.parse(fs.readFileSync(path.join(root,'release.json'),'utf8'));
rel.build_id=build;rel.card_script_sha256=sha(text);Object.assign(rel.card,{sha256:sha(png),script_sha256:sha(text),bytes:png.length});
rel.extensions['arknights-copy-worldbook'].manifest_version=JSON.parse(fs.readFileSync(path.join(root,'extensions/arknights-copy-worldbook/manifest.json'),'utf8')).version;
rel.changes.unshift('2026-12-05：角色管理收拢为形态确认弹窗；状态100字；超长独立记忆30字兜底保存并保留来源原文。');
fs.writeFileSync(path.join(root,'release.json'),JSON.stringify(rel,null,2)+'\n');
console.log(JSON.stringify({build,runtime_sha256:sha(text),card_sha256:sha(png),card_bytes:png.length}));
