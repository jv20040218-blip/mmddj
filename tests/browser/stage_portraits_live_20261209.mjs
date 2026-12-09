import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const server=http.createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(p==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><body>');return;}try{const f=path.join(repo,p);res.setHeader('Content-Type',f.endsWith('.json')?'application/json':'application/javascript');res.end(await fs.readFile(f));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(async()=>{
  const module=await import('/extensions/ark-independent-stage/portraits.mjs'),mapping=await module.ensurePortraits();
  const samples=[];
  for(const [name,form] of [['阿米娅','本格'],['拉芙希妮','幼年']]){
   const portrait=await Promise.race([module.portrait({name,current_form:form}),new Promise((_,r)=>setTimeout(()=>r(Error('image timeout: '+name)),25000))]);
   if(!portrait)throw Error('No mapping: '+name);
   const image=new Image();image.src=portrait.url;await image.decode();document.body.append(image);image.style.cssText='max-height:600px;max-width:45vw';
   samples.push({name,form,key:portrait.asset,width:image.naturalWidth,height:image.naturalHeight,source:portrait.source});
  }
  const missing=await module.portrait({name:'不存在的随机人物123'});
  const host=document.body.appendChild(document.createElement('button'));host.style.cssText='display:block;width:148px;height:220px;position:relative';
  module.enhance(host,{name:'阿米娅',current_form:'本格'},true,{url:null});
  await new Promise((resolve,reject)=>{const until=performance.now()+5000;const tick=()=>host.dataset.portraitSource==='V2.0'?resolve():performance.now()>until?reject(Error('supplement timeout')):setTimeout(tick,20);tick();});
  const bg=new Image();bg.crossOrigin='anonymous';bg.src='https://raw.githubusercontent.com/steve1316/ak-archive-story/20571b9c861bbb86080960a60d46bcbb18029619/backgrounds/bg_bridge.webp';await bg.decode();
  const response=await fetch('https://raw.githubusercontent.com/steve1316/ak-archive-story/20571b9c861bbb86080960a60d46bcbb18029619/audio/sound_beta_2/music/avg/m_avg_prts_intro.mp3');
  if(!response.ok)throw Error('audio '+response.status);const audio=new AudioContext();const buffer=await audio.decodeAudioData(await response.arrayBuffer());await audio.close();
  return {samples,unmatchedHidden:missing===null,records:mapping.records.length,moduleSupplementVisible:host.dataset.portraitSource==='V2.0',background:{width:bg.naturalWidth,height:bg.naturalHeight},audioDecodedSeconds:buffer.duration};
 });
 assert.ok(result.unmatchedHidden);assert.ok(result.samples.every(i=>i.width>100&&i.height>100));
 await page.screenshot({path:path.join(repo,'tests/browser/stage_portraits_live_20261209.png')});
 await fs.writeFile(path.join(repo,'tests/browser/stage_portraits_live_result_20261209.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close();await new Promise(r=>server.close(r));}
