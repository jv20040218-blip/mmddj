// Lightweight host only. Player, portrait mapper and resources load when requested.
const base=new URL('.',import.meta.url),KEY='arkIndependentStage';
const installed=!!window.__ARK_INDEPENDENT_STAGE__;
let portraitsPromise,portraitsLoaded,dialog,iframe,scope,currentIdentity,subscriptions=[],busy=false;
let chatView,chatSource,refreshId,waitForPanel,bootTimer;
let promptTag='',promptSequence=0,promptModule;
const PROMPT_KEY='ark_independent_stage_format';
const FORMAT='独立演出模式：只将本轮剧情正文放在<story>...</story>内，使用现代自然中文。旁白每行以“旁白：”开头，台词以人物名加冒号开头；每行约50字，长段拆行。场景明确时用单独一行“@地点 场景名”，人物登场时用“@登场 人物名”，情绪变化可写“@立绘 人物名，情绪”。不要为演出擅改人物身份、时代、剧情事实或替玩家决定行动。原有状态、好感、角色记忆和隐藏控制协议全部保留，置于story外；不要另造一套状态栏。';
const ctx=()=>window.SillyTavern?.getContext?.();
const identity=()=>{const c=ctx();return JSON.stringify([c?.characters?.[c?.characterId]?.avatar,c?.getCurrentChatId?.()??c?.chatId,c?.groupId]);};
const settings=()=>{const c=ctx();if(!c?.extensionSettings)throw Error('酒馆尚未就绪');return c.extensionSettings[KEY]??={};};
const preferences=(write=false)=>{
 const c=ctx(),avatar=c?.characters?.[c.characterId]?.avatar;
 if(!avatar||c.groupId)return null;
 if(!write)return c.extensionSettings?.[KEY]?.byAvatar?.[avatar];
 const s=settings();s.byAvatar??={};return s.byAvatar[avatar]??={};
};
async function syncProtocol(){
 const c=ctx();if(!c)return;const on=!!preferences()?.formatMode,tag=identity()+'|'+on;if(promptTag===tag)return;promptTag=tag;const seq=++promptSequence;
 let setter=c.setExtensionPrompt;
 if(!setter){if(!on&&!promptModule)return;promptModule??=import('/script.js');setter=(await promptModule).setExtensionPrompt;}
 if(seq===promptSequence)setter?.(PROMPT_KEY,on?FORMAT:'',1,0,false,0);
}
const portraitModule=()=>portraitsPromise??=import('./portraits.mjs?v=1.0.2').then(m=>{portraitsLoaded=m;return m;}).catch(e=>{portraitsPromise=null;throw e;});
if(!installed)window.__ARK_INDEPENDENT_STAGE__={version:'1.0.2',enhancePortrait:(...args)=>{portraitModule().then(m=>m.enhance(...args)).catch(()=>{});},releasePortraits:host=>portraitsLoaded?.release(host),ensurePortraits:()=>portraitModule().then(m=>m.ensurePortraits()),open};
function close(){
 cancelAnimationFrame(refreshId);refreshId=0;
 try{iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.dispose();}catch{}
 for(const off of subscriptions.splice(0))try{off();}catch{}
 dialog?.remove();dialog=null;iframe=null;scope=null;chatView=chatSource=null;
}
function check(){if(currentIdentity!==identity())throw Error('聊天已切换，请重新打开独立演出');const c=ctx();if(!c||c.onlineStatus==='no_connection')throw Error('请先连接模型');if(document.body.dataset.generating==='true'||busy)throw Error('当前正在生成，请稍后');return c;}
async function send(text){
 check();if(typeof text!=='string'||!text.trim())throw Error('发送内容为空');
 const input=document.querySelector('#send_textarea'),button=document.querySelector('#send_but');
 if(!input||!button||button.disabled)throw Error('酒馆发送入口尚未就绪');if(input.value.trim())throw Error('酒馆输入框已有草稿，请先处理');
 if(document.querySelector('#file_form input[type=file]')?.files?.length)throw Error('请先处理待发送的附件');
 const c=ctx(),events=c.eventSource,types=c.eventTypes||c.event_types;
 if(!events?.on||!types?.GENERATION_ENDED)throw Error('酒馆生成事件不可用');
 busy=true;
 try{
  await new Promise((resolve,reject)=>{
   const off=()=>{events.off?.(types.GENERATION_ENDED,end);events.off?.(types.GENERATION_STOPPED,stop);events.off?.(types.CHAT_CHANGED,changed);clearTimeout(timer);};
   const end=()=>{off();resolve();},stop=()=>{off();reject(Error('本次生成已停止'));},changed=()=>{off();reject(Error('聊天已切换'));};
   const timer=setTimeout(()=>{off();reject(Error('生成尚未结束，请回酒馆查看'));},30*60000);
   events.on(types.GENERATION_ENDED,end);events.on(types.GENERATION_STOPPED,stop);events.on(types.CHAT_CHANGED,changed);
   input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));button.click();
  });
 }finally{busy=false;}
}
async function reroll(opts){const c=check();if(opts?.modified)return send(String(opts.editedText||''));if(!c.chat?.at(-1)||c.chat.at(-1).is_user)throw Error('最新一楼不是AI回复');await c.generate('swipe');}
// Capture one projection per change. Rendering multiple speakers must not copy every floor.
function viewContext(data){
 const c=ctx(),id=c.characterId,characters=(c.characters||[]).slice(),original=characters[id];
 if(!chatView||chatSource!==c.chat||chatView.length!==c.chat?.length){
  chatSource=c.chat;chatView=(c.chat||[]).map(m=>({...m}));
 }
 if(original)characters[id]={...original,data:{...original.data,extensions:{...original.data?.extensions,story_stage:data}}};
 return {characters,characterId:id,chatId:c.chatId,groupId:c.groupId,chatMetadata:{},
  chat:chatView,name1:c.name1,name2:c.name2,onlineStatus:c.onlineStatus,
  getCurrentChatId:()=>c.getCurrentChatId?.()??c.chatId,extensionSettings:scope,eventSource:stageEvents,
  substituteParams:text=>c.substituteParams?.(text)??String(text??'').replaceAll('{{user}}',c.name1||'玩家').replaceAll('{{char}}',c.name2||'角色'),
  saveSettingsDebounced:()=>c.saveSettingsDebounced?.(),getRequestHeaders:()=>({'Content-Type':'application/json'})};
}
// The isolated player has no worldbook. Limit subscriptions to this dialog lifetime.
const stageEvents={
 on(type,fn){
  const bus=ctx()?.eventSource;if(!bus?.on)return;
  bus.on(type,fn);subscriptions.push(()=>bus.off?bus.off(type,fn):bus.removeListener?.(type,fn));
 },
 removeListener(type,fn){const bus=ctx()?.eventSource;if(bus?.off)bus.off(type,fn);else bus?.removeListener?.(type,fn);}
};
function getPortraitForms(){
 if(currentIdentity!==identity()||ctx()?.groupId)return [];
 try{
  const snapshot=window.__ARK_COPY_WORLDBOOK__?.manager?.listPortraitForms?.();
  return snapshot?.ok?snapshot.characters:[];
 }catch{return [];}
}
function refresh(){
 chatView=null;
 if(!dialog||refreshId)return;
 refreshId=requestAnimationFrame(()=>{
  refreshId=0;
  if(currentIdentity!==identity())return close();
  iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.refresh();
 });
}
export async function open(mode='player'){
 if(dialog){iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.open(mode);return;}
 const c=ctx();if(!c?.characters?.[c.characterId])throw Error('请先打开你的角色卡聊天');
 currentIdentity=identity();const s=settings();s.byAvatar??={};const avatar=c.characters[c.characterId].avatar;scope=s.byAvatar[avatar]??={};
 dialog=document.createElement('dialog');dialog.id='ark-independent-stage';dialog.setAttribute('aria-label','独立剧情演出');
 dialog.style.cssText='box-sizing:border-box;margin:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);border:0;background:#0b1420;color:#edf4f7;width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;overflow:hidden;display:flex;flex-direction:column';
 const bar=document.createElement('div');bar.style.cssText='display:flex;align-items:center;padding:4px 10px;gap:10px;font:14px system-ui';
 const label=document.createElement('span');label.textContent='独立演出 · 名片只追加新消息';label.style.flex='1';
 const exit=document.createElement('button');exit.textContent='返回酒馆';exit.style.cssText='min-height:44px;padding:5px 12px;white-space:nowrap';exit.onclick=close;bar.append(label,exit);
 iframe=document.createElement('iframe');iframe.title='独立剧情演出';iframe.style.cssText='border:0;width:100%;flex:1;min-height:0;display:block';
 const frame=iframe;
 iframe.onload=()=>{
  if(frame!==iframe||identity()!==currentIdentity)return;
  iframe.contentWindow.__ARK_STAGE_BRIDGE__={getContext:viewContext,getPortraitForms,send,reroll,mode};iframe.contentWindow.dispatchEvent(new Event('ark-stage-init'));
 };
 iframe.src=new URL('stage.html?v=1.0.2',base).href;dialog.append(bar,iframe);document.body.append(dialog);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.showModal();
 const types=c.eventTypes||c.event_types||{};
 for(const key of ['MESSAGE_RECEIVED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_DELETED','MESSAGE_EDITED','GENERATION_ENDED']){
  const name=types[key];if(name)stageEvents.on(name,refresh);
 }
}
function mount(){
 void syncProtocol().catch(()=>{promptTag='';});
 const target=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings');const existing=document.querySelector('#ark-independent-stage-settings');
 if(existing){existing.querySelector('[data-format-mode]').checked=!!preferences()?.formatMode;return;}if(!target)return;
 const panel=document.createElement('details');panel.id='ark-independent-stage-settings';panel.style.cssText='padding:10px;border:1px solid currentColor;margin:8px 0';
 const title=document.createElement('summary');title.textContent='独立剧情演出';panel.append(title);
 const note=document.createElement('p');note.textContent='播放器、背景与声音、行动名片按需加载。不会改写已有正文、切换世界书或覆盖存档。';panel.append(note);
 const label=document.createElement('label'),toggle=document.createElement('input');toggle.type='checkbox';toggle.dataset.formatMode='1';toggle.checked=!!preferences()?.formatMode;
 toggle.onchange=()=>{const p=preferences(true);if(!p){toggle.checked=false;return;}p.formatMode=toggle.checked;ctx().saveSettingsDebounced?.();void syncProtocol().catch(e=>{note.textContent=e.message;});};
 label.append(toggle,' 演出格式（仅影响后续回复，旧消息保持原样）');label.style.display='block';panel.append(label);
 for(const [mode,label]of [['player','打开剧情播放器'],['starter','行动名片／开局生成器'],['music','背景与声音'],['portraits','立绘与表情']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='min-height:44px;margin:4px;padding:7px 12px';b.onclick=()=>open(mode).catch(e=>{note.textContent=e.message;});panel.append(b);}
 target.append(panel);
}
function boot(attempt=0){
 const c=ctx(),types=c?.eventTypes||c?.event_types;
 if(!c?.eventSource?.on||!types?.CHAT_CHANGED){
  if(attempt<20)bootTimer=setTimeout(()=>boot(attempt+1),Math.min(1500,100*(attempt+1)));
  else if(c)mount();
  return;
 }
 c.eventSource.on(types.CHAT_CHANGED,()=>{close();mount();});
 for(const event of new Set([types.APP_READY,types.SETTINGS_LOADED,types.EXTENSIONS_FIRST_LOAD].filter(Boolean)))c.eventSource.on(event,mount);
 mount();
 if(!document.querySelector('#ark-independent-stage-settings')){
  waitForPanel=new MutationObserver(()=>{
   if(document.querySelector('#extensions_settings2,#extensions_settings')){waitForPanel.disconnect();mount();}
  });
  waitForPanel.observe(document.documentElement,{childList:true,subtree:true});
 }
}
if(!installed){boot();window.addEventListener('pagehide',()=>{clearTimeout(bootTimer);waitForPanel?.disconnect();close();});}
