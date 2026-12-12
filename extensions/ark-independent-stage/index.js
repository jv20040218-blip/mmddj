// Lightweight host only. Player, portrait mapper and resources load when requested.
const base=new URL('.',import.meta.url),KEY='arkIndependentStage';
const installed=!!window.__ARK_INDEPENDENT_STAGE__;
let portraitsPromise,portraitsLoaded,dialog,iframe,scope,currentIdentity,subscriptions=[],busy=false;
let promptTag='',promptSequence=0,promptModule;
const PROMPT_KEY='ark_independent_stage_format';
const FORMAT='独立演出模式：只将本轮剧情正文放在<story>...</story>内，使用现代自然中文。旁白每行以“旁白：”开头，台词以人物名加冒号开头；每行约50字，长段拆行。场景明确时用单独一行“@地点 场景名”，人物登场时用“@登场 人物名”，情绪变化可写“@立绘 人物名，情绪”。不要为演出擅改人物身份、时代、剧情事实或替玩家决定行动。原有状态、好感、角色记忆和隐藏控制协议全部保留，置于story外；不要另造一套状态栏。';
const ctx=()=>window.SillyTavern?.getContext?.();
const identity=()=>{const c=ctx();return JSON.stringify([c?.characters?.[c?.characterId]?.avatar,c?.getCurrentChatId?.()??c?.chatId,c?.groupId]);};
const settings=()=>{const c=ctx();if(!c?.extensionSettings)throw Error('酒馆尚未就绪');return c.extensionSettings[KEY]??={};};
const preferences=()=>{const c=ctx(),avatar=c?.characters?.[c.characterId]?.avatar;if(!avatar)return null;const s=settings();s.byAvatar??={};return s.byAvatar[avatar]??={};};
async function syncProtocol(){
 const c=ctx();if(!c)return;const on=!!preferences()?.formatMode,tag=identity()+'|'+on;if(promptTag===tag)return;promptTag=tag;const seq=++promptSequence;
 let setter=c.setExtensionPrompt;
 if(!setter){if(!on&&!promptModule)return;promptModule??=import('/script.js');setter=(await promptModule).setExtensionPrompt;}
 if(seq===promptSequence)setter?.(PROMPT_KEY,on?FORMAT:'',1,0,false,0);
}
const portraitModule=()=>portraitsPromise??=import('./portraits.mjs?v=1.0.1').then(m=>{portraitsLoaded=m;return m;}).catch(e=>{portraitsPromise=null;throw e;});
if(!installed)window.__ARK_INDEPENDENT_STAGE__={version:'1.0.1',enhancePortrait:(...args)=>{portraitModule().then(m=>m.enhance(...args)).catch(()=>{});},releasePortraits:host=>portraitsLoaded?.release(host),ensurePortraits:()=>portraitModule().then(m=>m.ensurePortraits()),open};
function close(){
 iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.dispose();
 for(const off of subscriptions)off();subscriptions=[];dialog?.remove();dialog=null;iframe=null;busy=false;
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
function viewContext(data){
 const c=ctx(),id=c.characterId,characters=(c.characters||[]).slice(),original=characters[id];
 if(original)characters[id]={...original,data:{...original.data,extensions:{...original.data?.extensions,story_stage:data}}};
 return {characters,characterId:id,chatId:c.chatId,groupId:c.groupId,chatMetadata:{},
  chat:(c.chat||[]).map(m=>({...m})),name1:c.name1,name2:c.name2,onlineStatus:c.onlineStatus,
  getCurrentChatId:()=>c.getCurrentChatId?.()??c.chatId,extensionSettings:scope,eventSource:c.eventSource,
  substituteParams:text=>c.substituteParams?.(text)??String(text??'').replaceAll('{{user}}',c.name1||'玩家').replaceAll('{{char}}',c.name2||'角色'),
  saveSettingsDebounced:()=>c.saveSettingsDebounced?.(),getRequestHeaders:()=>({'Content-Type':'application/json'})};
}
export async function open(mode='player'){
 if(dialog){iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.open(mode);return;}
 const c=ctx();if(!c?.characters?.[c.characterId])throw Error('请先打开你的角色卡聊天');
 currentIdentity=identity();const s=settings();s.byAvatar??={};const avatar=c.characters[c.characterId].avatar;scope=s.byAvatar[avatar]??={};
 dialog=document.createElement('dialog');dialog.id='ark-independent-stage';dialog.style.cssText='padding:0;border:1px solid #64748b;background:#0b1420;color:#edf4f7;width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;overflow:hidden';
 const bar=document.createElement('div');bar.style.cssText='height:48px;display:flex;align-items:center;padding:4px 10px;gap:10px;font:14px system-ui';
 const label=document.createElement('span');label.textContent='独立演出 · 名片发送仅追加消息，不替换旧存档';label.style.flex='1';
 const exit=document.createElement('button');exit.textContent='返回酒馆';exit.style.cssText='min-height:40px;padding:5px 12px';exit.onclick=close;bar.append(label,exit);
 iframe=document.createElement('iframe');iframe.title='独立剧情演出';iframe.style.cssText='border:0;width:100%;height:calc(100% - 48px);display:block';
 iframe.src=new URL('stage.html',base).href;dialog.append(bar,iframe);document.body.append(dialog);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.showModal();
 iframe.onload=()=>{
  if(!iframe)return;
  iframe.contentWindow.__ARK_STAGE_BRIDGE__={getContext:viewContext,send,reroll,mode};iframe.contentWindow.dispatchEvent(new Event('ark-stage-init'));
 };
 const types=c.eventTypes||c.event_types||{};
 for(const key of ['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_DELETED']){
  const name=types[key];if(!name)continue;const fn=()=>{if(key==='CHAT_CHANGED')close();else iframe?.contentWindow?.__ARK_STAGE_PLAYER__?.refresh();};
  c.eventSource.on(name,fn);subscriptions.push(()=>c.eventSource.off?.(name,fn));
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
 toggle.onchange=()=>{const p=preferences();if(!p){toggle.checked=false;return;}p.formatMode=toggle.checked;ctx().saveSettingsDebounced?.();void syncProtocol().catch(e=>{note.textContent=e.message;});};
 label.append(toggle,' 演出格式（仅影响后续回复，旧消息保持原样）');label.style.display='block';panel.append(label);
 for(const [mode,label]of [['player','打开剧情播放器'],['starter','行动名片／开局生成器'],['music','背景与声音']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='min-height:44px;margin:4px;padding:7px 12px';b.onclick=()=>open(mode).catch(e=>{note.textContent=e.message;});panel.append(b);}
 target.append(panel);
}
if(!installed){mount();setInterval(mount,2000);window.addEventListener('pagehide',close);}
