try{
 if(!window.__ARK_STAGE_BRIDGE__)await new Promise(resolve=>addEventListener('ark-stage-init',resolve,{once:true}));
 const bridge=window.__ARK_STAGE_BRIDGE__,data=await(await fetch('./stage-data.json')).json();
 window.SillyTavern={getContext:()=>bridge.getContext(data)};
 window.TavernHelper=undefined;
 const nativeFetch=window.fetch.bind(window);
 window.fetch=(input,init)=>{
  const method=String(init?.method||input?.method||'GET').toUpperCase();
  if(method!=='GET'&&method!=='HEAD')return Promise.reject(Error('独立演出不直接写入角色卡或世界书'));
  return nativeFetch(input,init);
 };
 const {savedPoses}=await import('./portraits.mjs?v=1.0.2');
 let cached;
 bridge.savedPoses=map=>cached??=savedPoses(map,data.portraits,bridge.getPortraitForms?.()||[]);
 bridge.invalidatePoses=()=>{cached=null;};
 await import('./player.js?v=1.0.2');document.querySelector('#loading')?.remove();
 window.__ARK_STAGE_PLAYER__.open(bridge.mode);
}catch(e){console.error(e);const p=document.querySelector('#loading')||document.body.appendChild(document.createElement('p'));p.id='loading';p.textContent='加载未完成：'+e.message;}
