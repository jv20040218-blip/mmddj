'use strict';
// Rebuild the pre5 card/runtime from the reviewed native pre4 runtime and current data manifest.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex'),codec=require('./png_card.cjs');
const meta=JSON.parse(fs.readFileSync(path.join(root,'release.json')));assert.equal(meta.version,'1.9.6-pre5');
for(const k of ['data','packed_data','worldbook'])assert.equal(sha(fs.readFileSync(path.join(root,meta[k].path))),meta[k].sha256);
let runtime=fs.readFileSync(path.join(root,'runtime-v1.9.6-pre4.mjs'),'utf8').replaceAll('1.9.6-pre4','1.9.6-pre5').replaceAll('9ff16387db29',meta.data_version);
const build=sha(runtime).slice(0,12);runtime=runtime.replace(/globalThis\.__ARK_STORY_BUILD__="[a-f0-9]+";/,'globalThis.__ARK_STORY_BUILD__='+JSON.stringify(build)+';');
fs.writeFileSync(path.join(root,'runtime-v1.9.6-pre5.mjs'),runtime);
const original=codec.readCard(path.join(root,'cards/ark-story-v1.9.6-pre4.png')),card=structuredClone(original.card),name='明日方舟·剧情完整版（1.9.6-pre5）';
card.name=card.data.name=name;card.character_version=card.data.character_version=meta.version;
const script=card.data.extensions.tavern_helper.scripts.find(s=>s.name.startsWith('ARK_UI'));script.content=runtime;script.info+='\npre5 合入其余剧情资料，保留原生持久化及管理修复；修正5幕14份摘要截断记录。';
const png=codec.writeCard(original.buffer,original.chunk,card,path.join(root,meta.card.path));
Object.assign(meta,{build_id:build,card_script_sha256:sha(runtime)});Object.assign(meta.card,{sha256:sha(png),script_sha256:sha(runtime),bytes:png.length});
meta.changes=meta.changes.filter(s=>!s.startsWith('pre5 摘要补修'));meta.changes.unshift('pre5 摘要补修：对照原文修正5幕14份摘要记录；只动展示摘要及缓存版本，不动原文、路线指导、ID与顺序。');
fs.writeFileSync(path.join(root,'release.json'),JSON.stringify(meta,null,2)+'\n');
const dm=JSON.parse(fs.readFileSync(path.join(root,'data/data_manifest.json')));dm.build_id=build;fs.writeFileSync(path.join(root,'data/data_manifest.json'),JSON.stringify(dm,null,2)+'\n');
let index=fs.readFileSync(path.join(root,'index.js'),'utf8').replace(/data\/story_runtime\.[a-f0-9]{16}\.json\.gz/g,meta.packed_data.path).replace(/version: '[a-f0-9]{12}'/g,"version: '"+meta.data_version+"'");fs.writeFileSync(path.join(root,'index.js'),index);
console.log(JSON.stringify({version:meta.version,build,data_version:meta.data_version,card_sha:meta.card.sha256,runtime_sha:meta.card.script_sha256}));
