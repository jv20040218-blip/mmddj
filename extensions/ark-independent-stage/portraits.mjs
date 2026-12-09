let pending,engine,stage,mapper,lastOverrides='';
export async function ensurePortraits(){
 if(mapper)return mapper;
 if(!pending)pending=Promise.all([import('./portrait-engine.mjs'),fetch(new URL('portrait-catalog.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('立绘目录读取失败');return r.json();}),fetch(new URL('stage-data.json',import.meta.url)).then(r=>r.json())])
 .then(([module,catalog,data])=>{engine=module;stage=data;mapper=engine.createRepositoryPortraitMapping(catalog);return mapper;}).catch(e=>{pending=null;throw e;});
 return pending;
}
export async function portrait(actor,standard=false){
 const map=await ensurePortraits();
 const aliases=[actor.canonical_name,actor.name,...(actor.aliases||[]),'苇草'].filter(n=>n&& (n!=='苇草'||[actor.name,actor.canonical_name].includes('拉芙希妮')));
 let value;try{value=localStorage.getItem('ark_independent_portrait_overrides_v1')||'';}catch{}
 if(value!==lastOverrides){map.overrides.reload();lastOverrides=value;}
 const raw=standard?(actor.current_form||actor.default_form):(actor.current_form||actor.default_form);
 const label=String(typeof raw==='object'?raw?.label:raw||'').split(/[,，]/)[0].replace(/^.*?[（(]/,'').replace(/[）)]$/,'').trim();
 for(const name of aliases){
  const explicit=stage.portraits.forms[name+'（'+label+'）']||stage.portraits.forms[name+'('+label+')'];
  const selected=map.resolve(name,label||null,{defaults:stage.portraits.defaults,aliases:stage.portraits.aliases,forms:stage.portraits.forms},null,explicit);
  if(!selected)continue;
  const image=map.choose(selected,'平静')?.asset;if(!image)continue;
  const url=await map.hd.compose(image,true);
  if(url)return {url,source:'V2.0',asset:image.key,period:selected.pose.periodTag,exact:!!explicit||!label||label==='本格'||selected.pose.periodAliases.some(t=>label.includes(t))};
 }
 return null;
}
const observers=new WeakMap();
export function enhance(container,actor,standard,fallback){
 if(!container?.isConnected)return;
 container.dataset.arkSupplement='1';
 const win=container.ownerDocument.defaultView;
 const apply=async()=>{
  if(!container.isConnected)return;
  // An exact existing portrait remains authoritative; a failed one can use the supplement.
  const existing=container.querySelector('img');
  if(existing&&fallback?.exact&&fallback?.url){
   existing.addEventListener('error',()=>void applySupplement(),{once:true});return;
  }
  await applySupplement();
 };
 const applySupplement=async()=>{
  try{const resolved=await portrait(actor,standard);if(!resolved||!container.isConnected)return;
   const img=container.ownerDocument.createElement('img');img.alt=(actor.name||actor.canonical_name)+' 立绘';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
   img.onload=()=>{if(!container.isConnected)return;container.querySelectorAll('img,.ark-cb-ph,.ark-cb-empty').forEach(e=>e.remove());container.prepend(img);container.dataset.portraitSource='V2.0';container.dataset.portrait=resolved.exact?'exact':'approximate';if(!resolved.exact)img.title='同角色其它时期立绘（占位）';};
   img.src=resolved.url;
  }catch{} // Existing portrait/placeholder remains available on network failure.
 };
 if(win.IntersectionObserver){
  let observer=observers.get(win.document);if(!observer){observer=new win.IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);const fn=e.target.__arkPortraitLoad;delete e.target.__arkPortraitLoad;fn?.();}},{rootMargin:'160px'});observers.set(win.document,observer);}
  container.__arkPortraitLoad=apply;observer.observe(container);
 }else void apply();
}
export function release(host){
 if(!host)return;const observer=observers.get(host.ownerDocument);
 for(const target of host.querySelectorAll('[data-ark-supplement]')){observer?.unobserve(target);delete target.__arkPortraitLoad;}
}
