'use strict';

// Outbound selection only. Dates, wording, source rows and compressed groups on disk are never rewritten here.
const EVENT_BUDGET = 4200;
function liveMemory(rec,key,item) {
  const deleted=rec.memory_deleted?.[key];
  return item.active!==false && deleted!==true && (!deleted || deleted!==JSON.stringify(item.sections));
}
function memorySummary(rec) {
  let count=0,last=-1;
  for(const [key,item] of Object.entries(rec.memory_contributions||{})){
    if(!liveMemory(rec,key,item))continue;
    count++;
    if(item.message_id!=null && Number.isFinite(Number(item.message_id)))last=Math.max(last,Number(item.message_id));
  }
  return {count,last};
}
function portraitForms(characters) {
  const rows=[];
  for (const [id,rec] of Object.entries(characters||{})) {
    if (rec.enabled===false) continue;
    const current=rec.forms?.[rec.selection?.primary];
    if (!current) continue;
    const base=rec.memory_base_form || current;
    rows.push({character_id:id,name:rec.canonical_name||id,aliases:[...(rec.aliases||[])],
      memory_enabled:!!rec.memory_enabled,current_form_id:String(rec.selection.primary),
      current_form:current.label||current.comment_pk||'',
      base_form_id:String(base===current && rec.memory_enabled
        ? (current.entry_id??current.source_uid??current.form_id) : (base.form_id??base.entry_id??rec.selection.primary)),
      base_form_label:base.label||base.comment_pk||''});
  }
  return rows;
}

function category(text,sections={}) {
  if (/保密|知情|不知|没听说|未听说|不曾听|尚未获悉|未曾见|隐瞒|瞒着|只知道|误以为|误认|不清楚|传闻|秘密/.test(text)) return '知情范围';
  if (/承诺|约定|誓言|发誓|保证|答应|同意|拒绝|委托|条件|欠下|不得|必须|绝不|暂不|不再/.test(text)) return '承诺';
  if (sections['人际关系']||/雇佣|受雇|信任|朋友|师徒|亲人|恋人|同伴|效忠|结盟|身份|相识|初遇|称呼|护卫/.test(text)) return '关系';
  if (/现在|当前|暂时|正在|仍然|依然|已经|刚刚|已到|尚未|受伤|康复|离开|加入|离队|死亡|去世|失踪|获救/.test(text)) return '当前状态';
  return '经历';
}

function visibleText(text) {
  return String(text||'').replace(/<(wave_plan|ark_turn|think)>[\s\S]*?<\/\1>/gi,'')
    .replace(/<!--[\s\S]*?-->/g,'').replace(/(?:^|\n)[ \t>*-]*(?:好感|角色记忆)\s*[｜|][^\n]*/g,'').trim();
}
function contextFor(messages) {
  const recent=[];
  for (let i=messages.length-1; i>=0 && recent.length<5; i--) {
    const msg=messages[i]; if (!msg || msg.is_system) continue;
    const text=visibleText(msg.mes); if(text)recent.push({user:!!msg.is_user,text});
  }
  const current=recent.find(m=>m.user)?.text.slice(-600)||'';
  return {current,recent:recent.map(m=>m.text.slice(-650)).join('\n')};
}
function terms(text) {
  const out=new Set();
  for (const part of text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[]) {
    for(let i=1;i<part.length;i++)out.add(part.slice(i-1,i+1));
  }
  return out;
}
function matchTerms(text, query, nearby) {
  let current=0,recent=0;
  for(const word of terms(text)) {
    if(query.has(word))current++; else if(nearby.has(word))recent++;
  }
  return Math.min(12,current)*19+Math.min(8,recent)*3;
}
function eventText(event) {return typeof event==='string'?event:JSON.stringify(event??'');}
function eventsFor(rec) {
  const events=rec.dynamic?.[rec.active_timeline||'main']?.non_canon_events;
  return [...new Set(Array.isArray(events)?events:events?[events]:[])];
}
function pinnedTexts(rec) {
  const pins=new Set(),groups=rec.memory_compression?.groups||[];
  for(const key of Object.keys(rec.memory_pins||{})) {
    const row=rec.memory_contributions?.[key];
    if(!rec.memory_pins[key]||!row||row.active===false||rec.memory_deleted?.[key]===true||
      rec.memory_deleted?.[key]===JSON.stringify(row.sections))continue;
    if(row.sections?.['经历'])pins.add(row.sections['经历']);
    for(const g of groups)if(g.sources.includes(key))pins.add(g.text);
  }
  return pins;
}
function select(targets,messages) {
  const full=targets.map(eventsFor);
  const length=full.reduce((sum,events)=>sum+events.reduce((n,event)=>n+eventText(event).length+3,0),0);
  if(length<=EVENT_BUDGET)return full.map(remembered=>({remembered}));
  const context=contextFor(messages),query=terms(context.current),nearby=terms(context.recent);
  const ranked=[],picked=targets.map(()=>new Set());
  let left=EVENT_BUDGET;
  for(let actor=0; actor<targets.length;actor++) {
    const rec=targets[actor],events=full[actor],pins=pinnedTexts(rec);
    const names=[rec.canonical_name,...(rec.aliases||[])].filter(name=>typeof name==='string'&&name.length>1);
    const mention=names.some(n=>context.current.includes(n))?38:names.some(n=>context.recent.includes(n))?18:0;
    for(let i=0;i<events.length;i++) {
      const text=eventText(events[i]),cost=text.length+3;
      // Explicit pins take precedence over the soft prompt budget, including long merged memories.
      if(pins.has(text)){picked[actor].add(i);left-=cost;continue;}
      const age=events.length-1-i;
      const kind=category(text);
      const weight=kind==='经历'?0:kind==='当前状态'?12:32;
      const score=matchTerms(text,query,nearby)+mention+weight+(age===0?120:age<4?45:0)+8/(age+1);
      ranked.push({actor,i,score,cost});
    }
  }
  ranked.sort((a,b)=>b.score-a.score||b.i-a.i||a.actor-b.actor);
  for(const row of ranked) {
    if(row.cost<=left) {picked[row.actor].add(row.i);left-=row.cost;}
  }
  // One unusually long, relevant memory must not turn into a blank context. Never cut an event mid-sentence.
  if(ranked.length&&!picked.some(set=>set.size))picked[ranked[0].actor].add(ranked[0].i);
  return full.map((events,i)=>{
    const remembered=events.filter((_,j)=>picked[i].has(j));
    return remembered.length===events.length?{remembered}:{remembered,omitted:events.length-remembered.length};
  });
}

// Project only our own generated event block away from the in-memory lore view. Full native entries stay editable.
function projectEntries(payload,book,targets) {
  if(!payload || !targets.length)return;
  const lists=Array.isArray(payload)?[payload]:[payload.chatLore,payload.globalLore,payload.entries,payload.worldInfo];
  const managed=new Map(targets.filter(r=>r.clone_uid!=null).map(r=>[String(r.clone_uid),r]));
  for(const list of lists)if(Array.isArray(list))for(let i=0;i<list.length;i++) {
    const entry=list[i];
    if(!entry || entry.uid==null || (entry.world && entry.world!==book) || !entry.content)continue;
    const rec=managed.get(String(entry.uid));
    if(!rec || (!entry.world && entry.character_id!==rec.character_id) || entry.memory_shadow)continue;
    const events=eventsFor(rec);
    if(!events.length)continue;
    const block='【存档经历（正史外）】\n'+events.map(event=>'- '+eventText(event)).join('\n');
    if(!entry.content.includes(block))continue;
    list[i]={...entry,content:entry.content.replace(block,'')};
  }
}
module.exports={EVENT_BUDGET,portraitForms,category,select,visibleText,projectEntries,liveMemory,memorySummary};
