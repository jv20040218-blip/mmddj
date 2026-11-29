// Reports only script startup and layout state to the owner's own Tavern.
export function installConsoleDiagnostics(root=window) {
  if(root.__ARK_CONSOLE_DIAGNOSTICS__)return;
  const doc=root.document,errors=[],watched=new WeakSet();
  const clean=value=>String(value||'').replace(/sk-[\w-]+/g,'[redacted]').replace(/https?:\/\/[^\s"']+/g,'[resource]').slice(0,250);
  function attach(frame){
    if(!frame.id.startsWith('TH-script--')||watched.has(frame))return;
    try{
      const win=frame.contentWindow;if(!win)return;watched.add(frame);
      win.addEventListener('error',e=>{errors.push(clean(e.message||'script resource failed'));if(errors.length>12)errors.shift();});
      win.addEventListener('unhandledrejection',e=>{errors.push(clean(e.reason?.message||e.reason));if(errors.length>12)errors.shift();});
    }catch(_){}
  }
  function scan(){doc.querySelectorAll('iframe').forEach(attach);}
  scan();
  const observer=new root.MutationObserver(scan);observer.observe(doc.documentElement,{childList:true,subtree:true});
  function chainOf(node){
    const out=[];let n=node;
    for(let i=0;n&&i<5;i++,n=n.parentElement){
      const s=root.getComputedStyle(n),r=n.getBoundingClientRect();
      out.push({tag:n.tagName,id:n.id||'',cls:String(n.className||'').slice(0,60),position:s.position,display:s.display,h:Math.round(r.height),w:Math.round(r.width),cssH:s.height,transform:s.transform,contain:s.contain});
    }
    return out;
  }
  function snapshot(){
    const frames=[];
    for(const f of doc.querySelectorAll('iframe')){
      if(!f.id.startsWith('TH-script--'))continue;
      try{const w=f.contentWindow;frames.push({id:f.id,srcdoc:f.hasAttribute('srcdoc'),ready:w.document.readyState,vue:typeof w.Vue,helper:typeof w.getScriptId,build:w.__ARK_STORY_BUILD__||null,boot:!!w.__ARK_STORY_SINGLETON__,health:typeof w.__ARK_CONSOLE_HEALTH__==='function'?w.__ARK_CONSOLE_HEALTH__():null});}
      catch(_){frames.push({id:f.id,inaccessible:true});}
    }
    const roots=[...doc.querySelectorAll('#ark-ui-root')].map(n=>{const s=root.getComputedStyle(n),r=n.getBoundingClientRect();return{display:s.display,visibility:s.visibility,position:s.position,top:s.top,bottom:s.bottom,cssHeight:s.height,width:Math.round(r.width),height:Math.round(r.height),pointerEvents:s.pointerEvents,parent:n.parentElement?n.parentElement.className:null};});
    const first=doc.querySelector('#ark-ui-root');
    const c=root.SillyTavern?.getContext?.();
    return{version:1,at:new Date().toISOString(),viewport:{width:root.innerWidth,height:root.innerHeight,touch:root.navigator.maxTouchPoints>0},avatar:c?.characters?.[c.characterId]?.avatar||null,activeLock:!!root.__ARK_STATUSBAR_ACTIVE_LOCK__,controller:!!root.__ARK_CONSOLE_CONTROL__,frames,roots,page:{htmlHeight:Math.round(doc.documentElement.getBoundingClientRect().height),htmlCss:getComputedStyle(doc.documentElement).height,htmlTransform:getComputedStyle(doc.documentElement).transform,bodyHeight:Math.round(doc.body.getBoundingClientRect().height),bodyCss:getComputedStyle(doc.body).height,bodyPosition:getComputedStyle(doc.body).position,dvh:CSS.supports('height','100dvh')},chain:first?chainOf(first):[],errors:errors.slice()};
  }
  function visible(){return [...doc.querySelectorAll('#ark-ui-root')].some(n=>{const r=n.getBoundingClientRect();return root.getComputedStyle(n).display!=='none'&&r.width>30&&r.height>30;});}
  function show(report){
    doc.getElementById('ark-console-diagnosis')?.remove();
    const vw=Math.round(root.innerWidth||doc.documentElement.clientWidth||360),vh=Math.round(root.innerHeight||doc.documentElement.clientHeight||480);
    const box=doc.createElement('div');box.id='ark-console-diagnosis';box.style.cssText='position:fixed;top:12px;left:12px;width:'+Math.max(240,vw-24)+'px;height:'+Math.max(240,vh-24)+'px;z-index:2147483647;background:#17232b;color:white;padding:18px;overflow:auto;box-sizing:border-box;font:600 16px/1.5 system-ui';
    const title=doc.createElement('h3');title.textContent='控制台未能打开 · 现场诊断';box.appendChild(title);
    const note=doc.createElement('p');note.textContent='正在把启动状态保存到你的酒馆服务器，不包含聊天正文。';box.appendChild(note);
    const pre=doc.createElement('pre');pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:inherit';pre.textContent=JSON.stringify(report,null,2);box.appendChild(pre);
    const close=doc.createElement('button');close.textContent='关闭诊断';close.style.cssText='padding:12px;font:inherit';close.onclick=()=>box.remove();box.appendChild(close);doc.body.appendChild(box);
    return note;
  }
  async function report(){
    const data=snapshot(),note=show(data);
    try{
      const headers=root.SillyTavern?.getContext?.().getRequestHeaders?.();if(!headers)throw Error('请求接口未就绪');
      const bytes=new TextEncoder().encode(JSON.stringify(data)),encoded=btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
      const response=await root.fetch('/api/files/upload',{method:'POST',headers,body:JSON.stringify({name:'ark-console-diagnostic.txt',data:encoded})});
      if(!response.ok)throw Error('保存返回'+response.status);
      note.textContent='诊断已保存。请回到对话告诉我“已点”，我会直接读取报告继续修复。';
    }catch(e){note.textContent='自动保存失败：'+clean(e.message)+'。请把此窗口截图发给我。';}
  }
  doc.addEventListener('click',event=>{
    const button=event.target?.closest?.('.qr--button');
    if(!button||button.textContent.trim()!=='📖 控制台开关'||visible())return;
    root.setTimeout(()=>{if(!visible())report();},800);
  },true);
  root.__ARK_CONSOLE_DIAGNOSTICS__={snapshot,report};
}
