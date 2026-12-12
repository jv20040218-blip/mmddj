let pending,engine,stage,mapper,lastOverrides='';
export async function ensurePortraits(){
 if(mapper)return mapper;
 if(!pending)pending=Promise.all([import('./portrait-engine.mjs'),fetch(new URL('portrait-catalog.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('立绘目录读取失败');return r.json();}),fetch(new URL('stage-data.json',import.meta.url)).then(r=>r.json())])
 .then(([module,catalog,data])=>{engine=module;stage=data;mapper=engine.createRepositoryPortraitMapping(catalog);return mapper;}).catch(e=>{pending=null;throw e;});
 return pending;
}
const clean=v=>String(v??'').normalize('NFKC').trim();
export function formLabel(actor,standard=false){
 const raw=standard?actor.default_form:actor.base_form_label||actor.current_form||actor.default_form;
 const text=clean(typeof raw==='object'?raw?.label:raw);
 const label=text.match(/\(([^()]+)\)$/u)?.[1]||text;
 return label.split(',')[0].trim();
}
// The same selector is used by the character panel and the isolated player.
// Prefer a matching catalog period over a contradictory legacy form shortcut.
export function resolveForm(map,config,actor,standard=false){
 const label=formLabel(actor,standard);
 const names=new Set([actor.canonical_name,actor.name,...(Array.isArray(actor.aliases)?actor.aliases:[])].map(clean).filter(Boolean));
 if(names.has('拉芙希妮'))names.add('苇草');
 let fallback=null;
 for(const name of names){
  const explicit=config.forms?.[name+'（'+label+'）']||config.forms?.[name+'('+label+')'];
  const byPeriod=map.resolve(name,label||null,config);
  const mapped=explicit&&map.resolve(name,null,config,null,explicit);
  const matches=pose=>[pose?.periodTag,...(pose?.periodAliases||[])].some(t=>{
   const s=clean(t);return s&&label&&(s===label||(s.length>=2&&label.includes(s))||(label.length>=2&&s.includes(label)));
  });
  const selected=matches(byPeriod?.pose)?byPeriod:mapped||byPeriod;
  if(!selected?.pose)continue;
  const {pose}=selected;
  const young=/幼年|童年|幼龙|年幼/u.test(label);
  const unsupported=young&&![pose.periodTag,...(pose.periodAliases||[])].some(s=>/幼年|童年|幼龙|年幼/u.test(s));
  const exact=!unsupported&&(!!mapped||!label||label==='本格'||matches(pose));
  if(fallback&&fallback.selected.pose.owner!==pose.owner)continue;
  const item={selected,exact,unsupported};
  if(exact)return item;
  fallback??=item;
 }
 return fallback;
}
export function savedPoses(map,config,actors){
 const poses=Object.create(null);
 for(const actor of actors||[]){
  if(!formLabel(actor))continue;
  const form=resolveForm(map,config,actor);
  if(!form||(!form.exact&&!form.unsupported))continue;
  const {owner,id}=form.selected.pose;
  poses[owner.id]=form.unsupported?null:id;
 }
 return poses;
}
export async function portrait(actor,standard=false){
 const map=await ensurePortraits();
 let value;try{value=localStorage.getItem('ark_independent_portrait_overrides_v1')||'';}catch{}
 if(value!==lastOverrides){map.overrides.reload();lastOverrides=value;}
 const result=resolveForm(map,stage.portraits,actor,standard);
 if(!result||result.unsupported)return null;
 const {selected,exact}=result;
 const image=map.choose(selected,'平静')?.asset;if(!image)return null;
 const url=await map.hd.compose(image,true);
 return url?{url,source:'V2.0',asset:image.key,period:selected.pose.periodTag,exact}:null;
}
const observers=new WeakMap();
export function enhance(container,actor,standard,fallback){
 if(!container?.isConnected)return;
 container.dataset.arkSupplement='1';
 const ticket=container.__arkPortraitTicket={};
 const active=()=>container.isConnected&&container.__arkPortraitTicket===ticket;
 const win=container.ownerDocument.defaultView;
 const apply=async()=>{
  if(!active())return;
  // An exact existing portrait remains authoritative; a failed one can use the supplement.
  const existing=container.querySelector('img');
  if(existing&&fallback?.exact&&fallback?.url&&(!existing.complete||existing.naturalWidth)){
   existing.addEventListener('error',()=>void applySupplement(),{once:true});return;
  }
  await applySupplement();
 };
 const applySupplement=async()=>{
  if(!active())return;
  try{await ensurePortraits();if(!active())return;
   const resolved=await portrait(actor,standard);if(!resolved||!active())return;
   const img=container.ownerDocument.createElement('img');img.alt=(actor.name||actor.canonical_name)+' 立绘';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
   img.onload=()=>{if(!active())return;container.querySelectorAll('img,.ark-cb-ph,.ark-cb-empty').forEach(e=>e.remove());container.prepend(img);container.dataset.portraitSource='V2.0';container.dataset.portrait=resolved.exact?'exact':'approximate';img.title=resolved.exact?resolved.period:'同角色其它时期立绘（占位）';};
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
 for(const target of host.querySelectorAll('[data-ark-supplement]')){observer?.unobserve(target);delete target.__arkPortraitLoad;delete target.__arkPortraitTicket;}
}
