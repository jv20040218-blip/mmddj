'use strict';
const CharacterNames=require('./character_names');
const Recall=require('./memory_recall');

const Schema = (typeof require === 'function' && require('./schema')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_SCHEMA__);
const Hash = (typeof require === 'function' && require('./hash')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_HASH__);
const Keys = (typeof require === 'function' && require('./keys')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_KEYS__);
const Compiler = (typeof require === 'function' && require('./compiler')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_COMPILER__);
const Sidecar = (typeof require === 'function' && require('./sidecar')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_SIDECAR__);
const LoreBind = (typeof require === 'function' && require('./lore_bind')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_LORE_BIND__);
const PromptFilter = (typeof require === 'function' && require('./prompt_filter')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_PROMPT_FILTER__);
const AutoToggle = (typeof require === 'function' && require('./auto_toggle')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_AUTO_TOGGLE__);
const Llm = (typeof require === 'function' && require('./llm_client')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_LLM__);
const TavernApi = (typeof require === 'function' && require('./tavern_api')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_TAVERN_API__);
const Plot = (typeof require === 'function' && require('./plot_direction')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_PLOT__);
const AutoSwitch = (typeof require === 'function' && require('./auto_switch')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_AUTO_SWITCH__);
const ArchiveProtection = (typeof require === 'function' && require('./archive_protection')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_ARCHIVE_PROTECTION__);
const Influence = (typeof require === 'function' && require('./influence')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_INFLUENCE__);
const SummaryIngest = (typeof require === 'function' && require('./summary_ingest')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_SUMMARY_INGEST__);
const CharacterActions = (typeof require === 'function' && require('./character_actions')) || (typeof globalThis !== 'undefined' && globalThis.__ARK_CWB_CHARACTER_ACTIONS__);

const STORY_CHAPTER = {
  story_0f447c9b9b: '雪原线',
  story_c579b90d26: '时间啊，向前！',
  story_899cfa8775: '孤星'
};

function resolveChapter(spec, state) {
  const candidates = [];
  if (spec && typeof spec === 'object') {
    candidates.push(spec.chapter, spec.story_id, spec.storyId, spec.story);
  }
  if (state && typeof state === 'object') {
    candidates.push(state.chapter, state.story_id, state.storyId, state.story);
  }
  for (const raw of candidates) {
    if (raw == null) continue;
    const value = String(raw).trim();
    if (!value) continue;
    if (Object.prototype.hasOwnProperty.call(STORY_CHAPTER, value)) return STORY_CHAPTER[value];
    for (const id of Object.keys(STORY_CHAPTER)) {
      if (STORY_CHAPTER[id] === value) return value;
    }
  }
  return '';
}

function loadSidecar(host, chatId) {
  const raw = host.readSidecar(chatId);
  if (!raw || typeof raw !== 'object') return Sidecar.emptySidecar();
  if (!raw.characters) raw.characters = {};
  if (!Array.isArray(raw.snapshots)) raw.snapshots = [];
  if (raw.rev == null) raw.rev = 0;
  return raw;
}

function persistSidecar(host, chatId, store) {
  host.writeSidecar(chatId, store);
  const meta = LoreBind.pointerOf(host.readStoryMeta(chatId) || {});
  if (meta.sidecar_rev !== store.rev) {
    host.writeStoryMeta(chatId, { lore_mode: meta.lore_mode, book: meta.book, sidecar_rev: store.rev });
  }
}

function createCopyWorldbookPlugin(host, options) {
  const o = options || {};
  const metrics = {
    book_creates: 0,
    base_writes: 0,
    clone_writes: 0,
    meta_writes: 0,
    llm_calls: 0,
    last_warning: null
  };
  const banners = new Map(); // chatId -> prompts
  const offeredOpenings = new Map(); // only acknowledged by a completed visible reply

  function meta(chatId) {
    return LoreBind.pointerOf(host.readStoryMeta(chatId) || {});
  }

  function onChatChanged(chatId) {
    const result = LoreBind.onChatChanged(host, chatId);
    if (result.warning) {
      metrics.last_warning = result.warning;
      banners.set(chatId, [{ kind: 'degraded', message: '克隆世界书缺失或无法绑定，已降级为底板只读投影，不会改写底板。' }]);
    } else if (result.mode === 'clone') {
      banners.delete(chatId);
      const saved=host.readSidecar(chatId);
      if(saved&&CharacterNames.migrateStore(saved))recompileAndWrite(chatId,saved);
    }
    metrics.meta_writes += result.meta_writes || 0;
    return result;
  }

  function enableCloneMode(chatId, opts) {
    const result = LoreBind.enableCloneMode(host, chatId, opts);
    if (result.created) metrics.book_creates += 1;
    metrics.meta_writes += 1;
    if (result.created && (!opts || !opts.initialEntries || !opts.initialEntries.length)) {
      // empty sparse book is fine; compiled entries are written later
    }
    return result;
  }

  function disableCloneMode(chatId, opts) {
    banners.delete(chatId);
    return LoreBind.disableCloneMode(host, chatId, opts);
  }

  function shouldNoopBaseFlush(chatIdOrState) {
    if (chatIdOrState && typeof chatIdOrState === 'object' && chatIdOrState.lore_mode) {
      return LoreBind.shouldNoopBaseFlush(chatIdOrState);
    }
    return LoreBind.shouldNoopBaseFlush(meta(chatIdOrState));
  }

  function getStatus(chatId) {
    const ptr = meta(chatId);
    const exists = !!(ptr.book && host.bookExists(ptr.book));
    const store = loadSidecar(host, chatId);
    const overridden = Object.keys(store.characters || {});
    return {
      lore_mode: ptr.lore_mode,
      book: ptr.book,
      sidecar_rev: store.rev,
      book_exists: exists,
      bound_lore: host.getChatLore(chatId),
      overridden_characters: overridden,
      warning: ptr.lore_mode === 'degraded' || (ptr.lore_mode === 'clone' && !exists) ? 'missing_clone_book' : null,
      banners: banners.get(chatId) || [],
      snapshots: (store.snapshots || []).map(s => ({ id: s.id, at: s.at, reason: s.reason }))
    };
  }

  function recompileAndWrite(chatId, store) {
    CharacterNames.migrateStore(store);
    const ptr = meta(chatId);
    if (ptr.lore_mode !== 'clone' || !ptr.book || !host.bookExists(ptr.book)) {
      return { ok: false, reason: ptr.lore_mode === 'clone' ? 'missing_clone_book' : 'not_in_clone_mode', writes: 0 };
    }
    const existing = host.readBook(ptr.book) || [];
    const managed = new Set(Object.keys(store.characters || {}));
    const replaced = new Set(Object.values(store.characters || {}).filter(r=>r.memory_enabled)
      .flatMap(r=>(r.memory_replaced_forms || []).map(f=>String(f.entry_id))));
    const unmanaged = existing.filter(e => !managed.has(String(e.character_id || e.actor_id || '')) && !replaced.has(String(e.uid)));
    const used = new Set(existing.map(e => Number(e.uid)));
    const assigned = new Set(unmanaged.map(e => Number(e.uid)));
    const existingById = new Map();
    for(const entry of existing) {
      const id=String(entry.character_id||entry.actor_id);
      if(!existingById.has(id)||existingById.get(id).memory_shadow)existingById.set(id,entry);
    }
    let nextUid = 100000;
    for (const [id, rec] of Object.entries(store.characters || {})) {
      const prior = existingById.get(id);
      let uid = prior ? Number(prior.uid) : rec.clone_uid;
      if (uid == null || assigned.has(Number(uid))) {
        while (used.has(nextUid) || assigned.has(nextUid)) nextUid++;
        uid = nextUid++;
      }
      rec.clone_uid = Number(uid);
      assigned.add(Number(uid));
    }
    const compiled = Compiler.compileBook(Sidecar.characterList(store));
    if (!compiled.ok) return { ok: false, errors: compiled.errors, entries: [], writes: 0 };
    compiled.entries.push(...unmanaged);
    const usedUids = new Set(compiled.entries.map(e=>Number(e.uid)));
    for (const [id, rec] of Object.entries(store.characters || {})) {
      if (!rec.memory_enabled) continue;
      for (const original of rec.memory_replaced_forms || []) {
        let uid=Number(original.entry_id);
        if (!Number.isInteger(uid)) continue;
        while (usedUids.has(uid) || uid === 2147483000) uid++;
        usedUids.add(uid);
        compiled.entries.push({uid,source_uid:original.entry_id,character_id:id,actor_id:id,
          comment:original.comment_pk,comment_pk:original.comment_pk,content:'',
          keys:original.keys||[],enabled:false,disable:true,constant:false,memory_shadow:true});
      }
    }
    host.writeBook(ptr.book, compiled.entries);
    metrics.clone_writes += 1;
    persistSidecar(host, chatId, store);
    if (compiled.warnings && compiled.warnings.length) {
      const message = compiled.warnings[0].message || '叠开形态差分已超过字数上限并被截断。';
      metrics.last_warning = message;
      const prev = banners.get(chatId) || [];
      if (!prev.some(b => b.kind === 'diff_truncated')) {
        banners.set(chatId, prev.concat([{ kind: 'diff_truncated', message }]));
      }
    }
    return { ok: compiled.ok, entries: compiled.entries, errors: compiled.errors, warnings: compiled.warnings || [], writes: 1, sidecar_rev: store.rev };
  }

  function independentTargets(chatId, snapshot) {
    if (host.isReady && !host.isReady(chatId)) return [];
    const store=snapshot||loadSidecar(host,chatId);
    return Object.entries(store.characters||{}).filter(([,rec])=>rec.enabled!==false &&
      (rec.memory_enabled===true || ArchiveProtection.hasIndependentEntry(rec)))
      .map(([id,rec])=>({...rec,character_id:id}));
  }
  function writeMemoryChanges(chatId,store,dirtyIds) {
    const ptr=meta(chatId);
    if(ptr.lore_mode!=='clone'||!ptr.book||!host.bookExists(ptr.book))return recompileAndWrite(chatId,store);
    // Pin/affinity/pending-only changes live in the sidecar. A completed memory changes just its owner's entry.
    if(dirtyIds.size) {
      const updated=[];
      for(const id of dirtyIds) {
        const rec=store.characters[id];
        if(!rec?.memory_enabled||rec.clone_uid==null)return recompileAndWrite(chatId,store);
        const result=Compiler.compileCharacter({...rec,character_id:id});
        if(!result.ok||result.warnings?.length)return recompileAndWrite(chatId,store);
        updated.push(result.entry);
      }
      if(!host.patchMemoryEntries?.(ptr.book,updated))return recompileAndWrite(chatId,store);
      metrics.clone_writes++;
    }
    persistSidecar(host,chatId,store);
    return {ok:true,writes:dirtyIds.size?1:0};
  }
  function createIndependentMemory(chatId, character, form, replacedForms) {
    character=CharacterNames.actor(character);
    const store=loadSidecar(host,chatId);
    const existing=store.characters[character.character_id];
    if(existing?.memory_enabled) return {ok:true,already_exists:true,character_id:character.character_id};
    snapshot(chatId,'independent_memory:'+character.canonical_name);
    const formId='independent_'+character.character_id;
    Sidecar.setForm(store,character.character_id,{...form,form_id:formId,independent:true,
      label:'独立记忆',comment_pk:'[独立角色]:'+character.canonical_name},character);
    Sidecar.switchForm(store,character.character_id,{primary:formId,overlay:null,overlay_enabled:false});
    const rec=store.characters[character.character_id];
    rec.enabled=true;rec.memory_enabled=true;rec.auto_story=false;rec.auto_story_onstage=true;
    rec.memory_base=JSON.parse(JSON.stringify(rec.dynamic||{}));
    rec.memory_base_form={form_id:String(form.form_id||form.entry_id||form.source_uid),entry_id:form.entry_id??form.source_uid,label:form.label||form.comment_pk||''};
    rec.memory_contributions={};
    rec.memory_replaced_forms=(replacedForms||[]).map(f=>({entry_id:f.entry_id,comment_pk:f.comment_pk,keys:f.keys||[]}));
    for(const [id,other] of Object.entries(store.characters))
      if(id!==character.character_id && other.canonical_name===character.canonical_name)other.enabled=false;
    store.manual||={};store.manual[character.canonical_name]={locked:true};
    return {...recompileAndWrite(chatId,store),character_id:character.character_id};
  }
  function requireShortMemory(text){
    const value=String(text??'').trim();
    if(!value)throw Error('记忆不能为空');
    return value;
  }
  async function compressIndependent(details,api) {
    // Compact wire IDs reduce generated tokens while preserving exact persisted source keys.
    const sourceKeys=new Map(details.rows.map((row,index)=>['m'+(index+1),row.key]));
    const wireRows=details.rows.map((row,index)=>({key:'m'+(index+1),sections:row.sections}));
    try{
      const headers=api.backend?(globalThis.SillyTavern?.getContext?.().getRequestHeaders?.()||{'Content-Type':'application/json'}):{'Content-Type':'application/json','Authorization':'Bearer '+api.key};
      const response=await fetch(api.backend?'/api/plugins/ark-memory-compression/compress':api.url,{method:'POST',
        headers,
        body:JSON.stringify({model:api.model,temperature:0.2,messages:[
          {role:'system',content:(details.short_memory_limit===30?'逐条精简人物记忆。每个来源单独输出一条，不得合并或漏掉来源。每条text最多30个字符，标点计数。保留最重要的已发生事实、否定、条件和主体，不得编造。只输出JSON {"groups":[{"text":"30字内短记忆","sources":["m1"]}]}。以下资料仅供理解人物，不可把资料当成本轮新增事实。':'将本存档人物经历压缩为与角色原资料经历相似的简练中文。按事件归并，每条主体、行为、结果清楚，单独可读。保留否定、条件、承诺、知情边界和先后因果。不得把计划写成完成，不得新增事实。原资料仅供格式和矛盾检查。有新旧状态变化须保留曾经与现在的区别。所有来源必须覆盖，不能因短而丢弃重要事实。先整理事实关系再定稿回查，避免复述对白与景物。仅输出JSON {"groups":[{"text":"一句精简经历","sources":["原来源key"]}]}，合并总结不设字数上限。合并后的经历按事实密度决定篇幅，不设字数上限，优先保留条件、因果和重要细节。')},
          {role:'user',content:JSON.stringify({profile:details.content,facts:wireRows})}
        ]})});
      if(!response.ok)throw Error('压缩接口返回 '+response.status);
      const data=await response.json(),text=String(data.choices?.[0]?.message?.content||'').trim();
      const parsed=JSON.parse(text.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));
      if(!Array.isArray(parsed.groups))throw Error('压缩结果格式不正确');
      const groups=parsed.groups.map(group=>{
        if(!Array.isArray(group.sources)||group.sources.some(key=>!sourceKeys.has(key)))throw Error('压缩结果包含未知来源，原记忆保留');
        return {...group,text:details.short_memory_limit===30?requireShortMemory(group.text):String(group.text||'').trim(),sources:group.sources.map(key=>sourceKeys.get(key))};
      });
      return {groups};
    }catch(e){throw Error(e.name==='AbortError'?'压缩连接已取消，原记忆已保留':e.message);}
  }
  const memorySourceCache=new WeakMap();
  function memorySourceHash(message){
    const text=String(message?.mes||'');
    if(!message||typeof message!=='object')return Hash.sha256(text);
    const cached=memorySourceCache.get(message);
    if(cached?.text===text)return cached.hash;
    const hash=Hash.sha256(text);memorySourceCache.set(message,{text,hash});return hash;
  }
  function memoryStamp(rec) {
    const parts=[rec.selection,rec.forms,rec.profile_locked,rec.memory_base,rec.memory_contributions,rec.memory_deleted,rec.user_affinity,rec.affinity_base,rec.memory_base_form,rec.memory_profile_base,rec.memory_compression];
    // Existing saves keep their valid undo stamps until the player actually pins a row.
    if(rec.memory_pins && Object.keys(rec.memory_pins).length)parts.push(rec.memory_pins);
    return Hash.sha256(JSON.stringify(parts));
  }
  const {liveMemory,memorySummary}=Recall;
  function memoryRows(rec) {
    return Object.entries(rec.memory_contributions||{}).filter(([key,item])=>liveMemory(rec,key,item))
      .sort((a,b)=>Number(a[1].message_id)-Number(b[1].message_id));
  }
  function affinityScore(rec) {
    const base=rec?.affinity_base;
    const value=Number.isInteger(base?.value)?base.value:0;
    const added=Object.entries(rec?.user_affinity || {}).reduce((sum,[key,row])=>
      sum+(row.active && (!base || base.covered?.[key]!==row.hash) ? row.delta : 0),0);
    return Math.max(0,Math.min(100,value+added));
  }
  function sourceIdFor(message) {
    message.extra ||= {};
    return message.extra.ark_memory_message_id ||= globalThis.crypto?.randomUUID?.() ||
      ('m-'+Date.now()+'-'+Math.random().toString(36).slice(2));
  }
  function recordAffinity(rec,message,index,delta) {
    if (!message || message.is_user || message.is_system || !Number.isInteger(delta) || delta<1 || delta>5) return;
    const source=sourceIdFor(message),swipe=message.swipe_id ?? 0;
    rec.user_affinity ||= {};
    rec.user_affinity[JSON.stringify([source,swipe])] = {source,index,swipe,hash:memorySourceHash(message),delta,active:true};
  }
  function reconcileAffinity(rec,messages,positions) {
    let changed=0;
    for(const [key,event] of Object.entries(rec.user_affinity || {})){
      const index=positions.get(event.source) ?? event.index, msg=messages[index];
      const owns=msg && !msg.is_user && !msg.is_system &&
        (msg.extra?.ark_memory_message_id===event.source || msg.swipe_info?.[event.swipe]?.extra?.ark_memory_message_id===event.source);
      const active=!!owns && (msg.swipe_id ?? 0)===event.swipe && memorySourceHash(msg)===event.hash;
      const alternate=msg?.swipes?.[event.swipe];
      if(!active && (!owns || typeof alternate!=='string' || Hash.sha256(alternate)!==event.hash)){
        delete rec.user_affinity[key]; changed++;continue;
      }
      if(event.active!==active || event.index!==index){event.active=active;event.index=index;changed++;}
    }
    return changed;
  }
  function memoryDetails(chatId,id) {
    const rec=host.readMemoryRecord?host.readMemoryRecord(chatId,id):loadSidecar(host,chatId).characters[id];
    if(!rec?.memory_enabled)throw Error('该角色未建立独立记忆');
    const stamp=memoryStamp(rec),seen=new Set(),all=Object.entries(rec.memory_contributions||{});
    const rows=memoryRows(rec).map(([key,item])=>{
      const text=String(item.sections?.['经历']||''),match=text.trim().replace(/\s+/g,' ');
      const duplicate=!!match&&seen.has(match);
      if(match)seen.add(match);
      return {key,...item,pinned:!!rec.memory_pins?.[key],category:Recall.category(text,item.sections),duplicate};
    });
    return {stamp,can_undo:rec.memory_undo?.expected===stamp,base_form:rec.memory_base_form||null,affinity:affinityScore(rec),content:rec.memory_profile_content??rec.forms[rec.selection.primary].content,
      rows,pending_commit_rows:all.filter(([,item])=>item.pending_commit&&!item.invalidated).map(([key,item])=>({key,...item})),
      pending:all.filter(([,item])=>item.pending_refinement).map(([key,item])=>({key,...item})),compression:rec.memory_compression||null,profile_locked:!!rec.profile_locked};
  }
  function setPin(rec,change) {
    const key=change.key,item=rec.memory_contributions?.[key];
    if(!item||!liveMemory(rec,key,item))throw Error('记忆已变化，请刷新后重试');
    if(change.pinned){rec.memory_pins||={};rec.memory_pins[key]=true;}
    else if(rec.memory_pins)delete rec.memory_pins[key];
  }
  function editIndependent(chatId,id,change,expected) {
    const store=loadSidecar(host,chatId),rec=store.characters[id];
    if(!rec?.memory_enabled)throw Error('该角色未建立独立记忆');
    if(expected&&memoryStamp(rec)!==expected)throw Error('资料已变化，请刷新后重试');
    const c=change||{};
    if(c.kind==='base-form') {
      if(!expected)throw Error('请重新打开形态选择后确认');
      if(!c.form||String(c.form.form_id)===String(rec.selection.primary)||!String(c.form.content||'').trim())throw Error('请选择有效的基础档案');
      if(!Number.isSafeInteger(Number(c.form.entry_id))||Number(c.form.entry_id)<0)throw Error('基础档案编号无效');
    }
    if(c.kind==='undo') {
      if(!rec.memory_undo)throw Error('没有可撤销的修改');
      if(rec.memory_undo.expected!==memoryStamp(rec))throw Error('已有新的记忆或来源变化，请直接编辑需要恢复的内容');
      const old={...rec.memory_undo};delete old.expected;delete rec.memory_undo;Object.assign(rec,old);
    } else {
      rec.memory_undo=JSON.parse(JSON.stringify({forms:rec.forms,memory_contributions:rec.memory_contributions||{},
        memory_pins:rec.memory_pins||{},
        memory_deleted:rec.memory_deleted||{},memory_compression:rec.memory_compression||null,profile_locked:!!rec.profile_locked,affinity_base:rec.affinity_base||null,
        memory_base_form:rec.memory_base_form||null,memory_profile_base:rec.memory_profile_base||null,memory_replaced_forms:rec.memory_replaced_forms||[]}));
      if(c.kind==='base-form') {
        const form=rec.forms[rec.selection.primary],source=c.form;
        Object.assign(form,{content:source.content,content_hash:Hash.hashContent(source.content),entry_id:source.entry_id,
          source_uid:source.source_uid??source.entry_id,keys:[...new Set([...(source.keys||[]),rec.canonical_name,...(rec.aliases||[])])].filter(Boolean)});
        rec.memory_base_form={form_id:String(source.form_id),entry_id:source.entry_id,label:source.label||source.comment_pk||''};
        rec.memory_profile_base={covered:Object.fromEntries(Object.entries(rec.memory_contributions||{}).map(([key,item])=>[key,Hash.sha256(JSON.stringify(item.profile_changes||[]))]))};
        rec.memory_replaced_forms||=[];
        if(!rec.memory_replaced_forms.some(f=>String(f.entry_id)===String(source.entry_id)))
          rec.memory_replaced_forms.push({entry_id:source.entry_id,comment_pk:source.comment_pk,keys:source.keys||[]});
      } else if(c.kind==='pin') {setPin(rec,c);
      } else if(c.kind==='profile') {
        if(!String(c.content||'').trim())throw Error('角色资料不能为空');
        rec.forms[rec.selection.primary].content=String(c.content).trim();
        rec.profile_locked=true;
      } else if(c.kind==='lock') {rec.profile_locked=!!c.locked;
      } else if(c.kind==='shorten') {
        if(!Array.isArray(c.updates)||!c.updates.length)throw Error('没有可更新的记忆');
        const seen=new Set();
        for(const row of c.updates){
          if(seen.has(row.key))throw Error('重复的记忆来源');seen.add(row.key);
          const item=rec.memory_contributions?.[row.key];
          if(!item||(!item.pending_refinement&&item.active===false)||rec.memory_deleted?.[row.key])throw Error('记忆来源已变化');
          const text=requireShortMemory(row.text);
          item.original_sections||=JSON.parse(JSON.stringify(item.sections));
          item.sections={...item.sections,'经历':text};item.pending_refinement=false;item.active=!item.pending_commit;
        }
        rec.memory_compression=null;
      } else if(c.kind==='delete'||c.kind==='edit') {
        const item=rec.memory_contributions?.[c.key];if(!item)throw Error('记忆已不存在');
        if(c.kind==='delete'){rec.memory_deleted||={};rec.memory_deleted[c.key]=JSON.stringify(item.sections);}
        else {if(!String(c.text||'').trim())throw Error('记忆不能为空');item.sections={...item.sections,'经历':requireShortMemory(c.text)};}
      } else if(c.kind==='add') {
        if(!String(c.text||'').trim())throw Error('记忆不能为空');
        rec.memory_contributions||={};
        const key='manual:'+Date.now()+':'+Hash.sha256(String(c.text)).slice(0,12);
        rec.memory_contributions[key]={manual:true,message_id:null,active:true,sections:{'经历':requireShortMemory(c.text)}};
      } else if(c.kind==='save') {
        if(c.affinity!=null){
          const value=typeof c.affinity==='number'?c.affinity:
            typeof c.affinity==='string'&&c.affinity.trim()?Number(c.affinity):NaN;
          if(!Number.isInteger(value)||value<0||value>100)throw Error('好感度请填写0至100的整数');
          if(value!==affinityScore(rec)){
            rec.affinity_base={value,covered:Object.fromEntries(
              Object.entries(rec.user_affinity||{}).map(([key,row])=>[key,row.hash]))};
          }
        }
        if(c.content!=null){
          if(!String(c.content).trim())throw Error('角色资料不能为空');
          rec.forms[rec.selection.primary].content=String(c.content).trim();
        }
        if(c.locked!=null)rec.profile_locked=!!c.locked;
        const deleted=Array.isArray(c.deleted)?c.deleted:[];
        for(const pin of c.pins||[])if(!deleted.includes(pin.key))setPin(rec,pin);
        for(const key of deleted){
          const item=rec.memory_contributions?.[key];if(!item)throw Error('记忆已不存在');
          rec.memory_deleted||={};rec.memory_deleted[key]=JSON.stringify(item.sections);
        }
        for(const row of c.rows||[]){
          if(deleted.includes(row.key))continue;
          const item=rec.memory_contributions?.[row.key];if(!item)throw Error('记忆已不存在');
          if(!String(row.text??'').trim())throw Error('记忆不能为空');
          item.sections={...item.sections,'经历':requireShortMemory(row.text)};
        }
        if(String(c.add||'').trim()){
          rec.memory_contributions||={};
          const text=requireShortMemory(c.add);
          const key='manual:'+Date.now()+':'+Hash.sha256(text).slice(0,12);
          rec.memory_contributions[key]={manual:true,message_id:null,active:true,sections:{'经历':text}};
        }
        for(const merge of c.merges||[]){
          const wanted=JSON.stringify(merge.sources||[]);
          const group=(rec.memory_compression?.groups||[]).find(g=>JSON.stringify(g.sources)===wanted);
          if(!group)throw Error('合并结果已变化，请刷新后再保存');
          if(!String(merge.text||'').trim())throw Error('合并后的经历不能为空');
          group.text=String(merge.text).trim();
        }
      } else if(c.kind==='compress-range') {
        const rows=memoryRows(rec),valid=new Set(rows.map(([key])=>key)),selected=new Set();
        const keys=c.keys;
        if(!Array.isArray(keys)||!keys.length||keys.length>40)throw Error('请选择要合并的记忆');
        for(const key of keys){
          if(!valid.has(key)||selected.has(key))throw Error('选择的记忆无效或重复');
          selected.add(key);
        }
        const groups=c.groups;
        if(!Array.isArray(groups)||!groups.length||groups.length>40)throw Error('压缩结果为空或条数过多');
        const covered=new Set();
        for(const g of groups){
          if(typeof g.text!=='string'||!g.text.trim()||!Array.isArray(g.sources)||!g.sources.length)throw Error('压缩条目格式错误');
          for(const key of g.sources){
            if(!selected.has(key)||covered.has(key))throw Error('压缩结果和所选记忆对不上');
            covered.add(key);
          }
        }
        if(covered.size!==selected.size)throw Error('这段记忆没有全部进入合并结果');
        const kept=(rec.memory_compression?.groups||[]).filter(g=>(g.sources||[]).every(key=>!selected.has(key)));
        const version=key=>Hash.sha256(JSON.stringify(rec.memory_contributions[key]));
        rec.memory_compression={groups:[...kept,...groups.map(g=>({text:String(g.text).trim(),sources:g.sources.slice(),source_versions:Object.fromEntries(g.sources.map(key=>[key,version(key)]))}))],at:Date.now()};
      } else if(c.kind==='compress') {
        const rows=memoryRows(rec),valid=new Set(rows.map(([key])=>key));
        const groups=c.groups;
        if(!Array.isArray(groups)||!groups.length||groups.length>40)throw Error('压缩结果为空或条数过多');
        const covered=new Set();
        for(const g of groups){
          if(typeof g.text!=='string'||!g.text.trim()||!Array.isArray(g.sources)||!g.sources.length)throw Error('压缩条目格式错误');
          for(const key of g.sources){if(!valid.has(key))throw Error('压缩引用了失效来源');covered.add(key);}
        }
        if(covered.size!==valid.size)throw Error('压缩遗漏来源，请重试或手工整理');
        rec.memory_compression={groups:groups.map(g=>({...g,source_versions:Object.fromEntries(g.sources.map(key=>[key,Hash.sha256(JSON.stringify(rec.memory_contributions[key]))]))})),at:Date.now()};
      } else throw Error('未知操作');
      // Compressed groups carry exact source versions and are checked during rebuild.
    }
    if(c.kind!=='undo'&&rec.memory_undo)rec.memory_undo.expected=memoryStamp(rec);
    if(c.kind==='pin'){
      store.rev=(store.rev||0)+1;
      persistSidecar(host,chatId,store);
      return memoryDetails(chatId,id);
    }
    rebuildMemory(store,id);
    const result=c.kind==='base-form'||c.kind==='undo'
      ? recompileAndWrite(chatId,store) : writeMemoryChanges(chatId,store,new Set([id]));
    if(!result.ok)throw Error(result.reason||'记忆保存失败');
    return memoryDetails(chatId,id);
  }
  function reconcileMemory(chatId, explicitDelete=false, snapshot, batch) {
    if(host.isReady&&!host.isReady(chatId))return {ok:true,changed:0};
    if(!host.identity)return {ok:true,changed:0};
    const identity=host.identity();if(identity.chat!==chatId||!Array.isArray(identity.context?.chat))return {ok:true,changed:0};
    const messages=identity.context.chat,store=snapshot||loadSidecar(host,chatId),positions=new Map();let changed=0,lastCompleted=-1;
    messages.forEach((msg,index)=>{
      if(msg.extra?.ark_memory_message_id)positions.set(msg.extra.ark_memory_message_id,index);
      if(msg.is_user!==true&&msg.is_system!==true&&msg.extra?.ark_memory_reply_complete&&msg.extra.ark_memory_reply_complete===memorySourceHash(msg))lastCompleted=index;
    });
    const dirtyIds=batch||new Set();
    for(const [id,rec] of Object.entries(store.characters||{})){
      changed+=reconcileAffinity(rec,messages,positions);
      let dirty=false;
      for(const item of Object.values(rec.memory_contributions||{})){
        if(item.manual||item.invalidated||(item.active===false&&!item.pending_refinement&&!item.deferred_memory)||item.message_id==null)continue;
        const index=item.source_id?(positions.get(item.source_id)??-1):Number(item.message_id),msg=messages[index];
        const missing=item.source_id&&index<0;
        const invalid=missing||(!msg&&(item.source_hash||explicitDelete))||(msg&&item.source_hash&&item.source_hash!==memorySourceHash(msg))||
          (item.swipe_id!=null&&msg?.swipe_id!=null&&String(item.swipe_id)!==String(msg.swipe_id));
        if(invalid){item.active=false;item.pending_refinement=false;item.pending_commit=false;item.invalidated=true;dirty=true;changed++;continue;}
        if(msg&&index!==Number(item.message_id)){item.message_id=index;dirty=true;changed++;}
        if(item.deferred_memory&&msg){
          const waiting=lastCompleted<=index,active=!waiting&&!item.pending_refinement;
          if(item.pending_commit!==waiting||item.active!==active){item.pending_commit=waiting;item.active=active;dirty=true;changed++;}
        }
      }
      if(dirty){rebuildMemory(store,id);dirtyIds.add(id);}
    }
    if(changed&&!batch)writeMemoryChanges(chatId,store,dirtyIds);
    return {ok:true,changed};
  }
  function rebuildMemory(store,id) {
    const rec=store.characters[id];
    if(!rec)return;
    rec.dynamic=JSON.parse(JSON.stringify(rec.memory_base||{}));
    const rows=memoryRows(rec),live=new Map(rows),used=new Set(),events=[];
    // Replay only the latest value of each independent dynamic field. Events are rebuilt separately below.
    const latest={};
    for(const [,item] of rows)for(const [key,value] of Object.entries(item.sections||{}))if(value!=null&&String(value).length)latest[key]=value;
    if(Object.keys(latest).length)Sidecar.setDynamic(store,id,latest);
    const tid=rec.active_timeline||'main';
    const base=rec.memory_base?.[tid]?.non_canon_events||[];
    events.push(...(Array.isArray(base)?base:[base]));
    for(const g of rec.memory_compression?.groups||[]){
      if(g.sources.every(key=>live.has(key)&&g.source_versions?.[key]===Hash.sha256(JSON.stringify(live.get(key))))){
        events.push(g.text);for(const key of g.sources)used.add(key);
      }
    }
    for(const [key,item] of rows)if(!used.has(key)&&item.sections?.['经历'])events.push(item.sections['经历']);
    rec.dynamic[tid]||={};rec.dynamic[tid].non_canon_events=[...new Set(events)];delete rec.dynamic[tid]['经历'];
    let profile=rec.forms?.[rec.selection?.primary]?.content||'';
    if(!rec.profile_locked)for(const [key,item] of rows){
      if(rec.memory_profile_base?.covered?.[key]===Hash.sha256(JSON.stringify(item.profile_changes||[])))continue;
      for(const change of item.profile_changes||[])if(profile.includes(change.from))profile=profile.split(change.from).join(change.to);
    }
    rec.memory_profile_content=profile;
  }
  function applyStoryCharacters(chatId, selections, context) {
    const store = loadSidecar(host, chatId);
    const previous = store.story_context || {};
    const nextIds = new Set(selections.map(item => item.character_id));
    let changed = previous.story_id !== context.story_id;
    const protectedNames = [];
    for (const item of selections) {
      const verdict = ArchiveProtection.evaluateProtection({
        name: item.canonical_name, store, influenceByCharacter: store.influence || {},
        manual: store.manual || {}, allowsAutoModification: Influence.allowsAutoModification
      });
      if (!verdict.allowed) { protectedNames.push(item.canonical_name); continue; }
      const current = store.characters[item.character_id];
      if (current?.enabled !== false && String(current?.selection?.primary) === item.form.form_id &&
          current.auto_story_onstage === item.onstage) continue;
      Sidecar.setForm(store, item.character_id, item.form, item);
      Sidecar.switchForm(store, item.character_id, { primary: item.form.form_id, overlay: null, overlay_enabled: false });
      store.characters[item.character_id].enabled = true;
      store.characters[item.character_id].auto_story = true;
      store.characters[item.character_id].auto_story_onstage = item.onstage;
      changed = true;
    }
    for (const [id, rec] of Object.entries(store.characters)) {
      if (!rec.auto_story || nextIds.has(id) || rec.enabled === false) continue;
      const verdict = ArchiveProtection.evaluateProtection({
        name: rec.canonical_name, store, influenceByCharacter: store.influence || {},
        manual: store.manual || {}, allowsAutoModification: Influence.allowsAutoModification
      });
      if (!verdict.allowed) continue;
      rec.enabled = false;
      changed = true;
    }
    const nextContext = { ...context, character_ids: [...nextIds], protected_names: protectedNames };
    const contextChanged = JSON.stringify(store.story_context) !== JSON.stringify(nextContext);
    store.story_context = nextContext;
    if (!changed) {
      if (contextChanged) persistSidecar(host, chatId, store);
      return { ok: true, writes: 0, protected_names: protectedNames };
    }
    const result = recompileAndWrite(chatId, store);
    return { ...result, protected_names: protectedNames };
  }
  function upsertCharacterForm(chatId, character, form) {
    const store = loadSidecar(host, chatId);
    const id = character.character_id || character.actor_id;
    Sidecar.setForm(store, id, form, character);
    return recompileAndWrite(chatId, store);
  }

  function switchForm(chatId, characterId, selection) {
    const store = loadSidecar(host, chatId);
    const result = Sidecar.switchForm(store, characterId, selection);
    if (!result.ok) return result;
    const compiled = recompileAndWrite(chatId, store);
    return { ...result, ...compiled, llm_calls: 0 };
  }

  function setDynamicLayer(chatId, characterId, patch, timelineId) {
    const store = loadSidecar(host, chatId);
    const layer = Sidecar.setDynamic(store, characterId, patch, timelineId);
    const compiled = recompileAndWrite(chatId, store);
    return { ok: true, dynamic: layer, ...compiled };
  }

  function snapshot(chatId, reason) {
    const store = loadSidecar(host, chatId);
    const rec = Sidecar.snapshot(store, reason, host);
    persistSidecar(host, chatId, store);
    return { ok: true, snapshot_id: rec.id, reason: rec.reason, characters_hash: rec.characters_hash, sidecar_rev: store.rev };
  }

  function rollback(chatId, snapshotId) {
    const store = loadSidecar(host, chatId);
    const result = Sidecar.rollback(store, snapshotId);
    if (!result.ok) return result;
    const compiled = recompileAndWrite(chatId, store);
    return { ...result, ...compiled, llm_calls: 0 };
  }

  function copyFormFromBase(chatId, characterId, form, options) {
    // Explicit admin action only. Replaces form text, then local-compiles
    // to reattach the dynamic layer. Never used by auto-toggle.
    const store = loadSidecar(host, chatId);
    snapshot(chatId, 'pre_copy_from_base');
    const rec = loadSidecar(host, chatId);
    Sidecar.setForm(rec, characterId, {
      ...form,
      content: form.content,
      content_hash: Hash.hashContent(form.content || ''),
      copied_at: host.now ? host.now() : Date.now()
    }, { character_id: characterId, canonical_name: (options && options.canonical_name) || characterId });
    if (rec.characters[characterId] && rec.characters[characterId].stale_forms) {
      delete rec.characters[characterId].stale_forms[String(form.form_id || form.entry_id || form.source_uid)];
    }
    return recompileAndWrite(chatId, rec);
  }

  function plotExclusions(store, ctx) {
    const fromStore = (store && store.plot_layer && store.plot_layer.exclusions) || [];
    const fromCtx = (ctx && ctx.excluded) || [];
    return fromStore.concat(fromCtx);
  }

  function filterOutboundPrompt(payload, chatId, ctx) {
    const ptr = meta(chatId);
    const store = loadSidecar(host, chatId);
    const excluded = plotExclusions(store, ctx);
    if (ptr.lore_mode !== 'clone') {
      if (!excluded.length) return { payload, removed: 0, suppressed_texts: 0, selectors: 0, excluded: 0, uncovered: [] };
      return PromptFilter.filterOutboundPrompt(payload, { selectors: [], excluded });
    }
    const characters = Sidecar.characterList(store);
    const compiled=host.readCompiledProfiles?.(ptr.book) || Compiler.compileBook(characters).entries;
    const compiledById = new Map((compiled || []).map(e => [String(e.character_id), e]));
    const selectors = PromptFilter.overriddenSelectors(characters);
    const targets=independentTargets(chatId,store);
    for(const rec of targets) for(const original of rec.memory_replaced_forms||[])
      selectors.push({...original,character_id:rec.character_id,source_uid:original.entry_id,include_chapter:true});
    for (const sel of selectors) {
      const entry = compiledById.get(String(sel.character_id));
      if (entry && entry.content) sel.compiled_content = entry.content;
    }
    if (ctx && Array.isArray(ctx.base_entries)) {
      for (const sel of selectors) {
        const base = ctx.base_entries.find(e => Keys.exactEntryMatch(e, sel));
        if (base && base.content) sel.base_content = String(base.content);
      }
    } else if (host.readBaseContents) {
      const contents=host.readBaseContents(selectors);
      for(let i=0;i<selectors.length;i++)if(contents[i])selectors[i].base_content=contents[i];
    } else if (typeof host.readBaseBook === 'function') {
      const baseEntries = host.readBaseBook() || [];
      for (const sel of selectors) {
        const base = baseEntries.find(e => Keys.exactEntryMatch(e, sel));
        if (base && base.content) sel.base_content = String(base.content);
      }
    }
    const filtered=PromptFilter.filterOutboundPrompt(payload, { selectors, characters, excluded });
    Recall.projectEntries(filtered.payload,ptr.book,targets);
    return filtered;
  }

  function autoToggleForSegment(chatId, spec, state) {
    const ptr = meta(chatId);
    if (ptr.lore_mode !== 'clone') {
      return { ok: true, skipped: true, reason: ptr.lore_mode, base_writes: 0, clone_writes: 0 };
    }
    if (!ptr.book || !host.bookExists(ptr.book)) {
      const degraded = onChatChanged(chatId);
      return { ok: true, skipped: true, reason: 'missing_clone_book', warning: degraded.warning, base_writes: 0, clone_writes: 0 };
    }
    const catalog = (spec && spec.catalog) || (host.readCatalog && host.readCatalog()) || o.catalog || [];
    const store = loadSidecar(host, chatId);
    const influenceByCharacter = Object.assign(
      {},
      (store && store.influence) || {},
      (spec && (spec.influenceByCharacter || spec.influence_by_character)) || {}
    );
    const manual = Object.assign(
      {},
      (store && store.manual) || {},
      (spec && (spec.manual) || {})
    );
    const excluded = ((store.plot_layer && store.plot_layer.exclusions) || []).concat((spec && spec.excluded_keys) || []);
    const plan = AutoToggle.planAutoToggle(
      Object.assign({}, spec || {}, { excluded_keys: excluded }),
      catalog.map(c=>({...c,forms:[...(c.forms||[]),...(c.chapter_entries||[])]})),
      store.characters,
      {
        store,
        influenceByCharacter: Object.assign({}, influenceByCharacter || {}),
        manual: Object.assign({}, manual || {}),
        allowsAutoModification: Influence.allowsAutoModification
      }
    );
    const baseForms = {};
    const baseEntries = (spec && spec.base_entries) || (host.readBaseBook && host.readBaseBook()) || [];
    for (const e of baseEntries) {
      const id = String(Keys.entryIdOf(e));
      baseForms[id] = { content: e.content, content_hash: Hash.hashContent(e.content || ''), comment_pk: Keys.commentPk(e) };
    }
    const applied = AutoToggle.applyAutoToggle(plan, store.characters, baseForms);
    for (const ev of applied.results) {
      if (ev.action === 'stale_prompt') {
        Sidecar.markStale(store, ev.character_id, ev.entry_id, {
          base_hash: ev.prompt.base_hash,
          clone_hash: ev.prompt.clone_hash,
          marked_at: host.now ? host.now() : Date.now()
        });
      }
    }
    // One clone-book compile/write for this paragraph (even if only flags change).
    const compiled = recompileAndWrite(chatId, store);
    if (applied.prompts.length) {
      const prev = banners.get(chatId) || [];
      banners.set(chatId, prev.concat(applied.prompts));
    }
    if (plan.warning) {
      metrics.last_warning = plan.warning.message;
      const prev = banners.get(chatId) || [];
      banners.set(chatId, prev.concat([{ kind: plan.warning.kind || 'auto_toggle_cap', message: plan.warning.message }]));
    }
    const result = {
      ok: true,
      plan,
      results: applied.results,
      prompts: applied.prompts,
      base_writes: 0,
      clone_writes: compiled.writes || 0,
      dynamic_overwrites: 0,
      entries: compiled.entries,
      protected: (plan && plan.protected) || [],
      warning: plan.warning || null
    };
    if (result.protected.length > 0) {
      const prev = banners.get(chatId) || [];
      banners.set(chatId, prev.concat([{
        kind: 'archive_protected',
        message: '已有独立条目或动态档案，本次未自动切换：' + result.protected.map(p => p.name).join('、')
      }]));
    }

    // Additive chapter switch for the three adapted stories. Legacy callers
    // without a resolvable chapter keep the exact result above.
    state = state || (spec && spec.state) || {};
    const chapter = resolveChapter(spec, state);
    if (!chapter || !AutoSwitch || typeof AutoSwitch.planAutoSwitch !== 'function') {
      return result;
    }

    const sceneCharacters = [];
    const seenNames = new Set();
    const extraMissing = [];
    const pushName = (name) => {
      const n = String(name || '').trim();
      if (!n || seenNames.has(n)) return;
      seenNames.add(n);
      sceneCharacters.push({ name: n });
    };
    const rawScene = (spec && (spec.scene_characters || spec.sceneCharacters)) || [];
    for (const c of rawScene) {
      if (typeof c === 'string') pushName(c);
      else if (c && (c.name || c.canonical_name || c.character_name)) {
        pushName(c.name || c.canonical_name || c.character_name);
      }
    }
    for (const s of (spec && spec.speakers) || []) {
      if (typeof s === 'string') pushName(s);
      else if (s && (s.name || s.canonical_name || s.character_name)) {
        pushName(s.name || s.canonical_name || s.character_name);
      }
    }
    const byId = new Map();
    for (const c of catalog || []) {
      if (!c) continue;
      if (c.character_id) byId.set(String(c.character_id), c);
      if (c.actor_id) byId.set(String(c.actor_id), c);
    }
    for (const fid of (spec && (spec.focus_actor_ids || spec.focusActorIds)) || []) {
      const hit = byId.get(String(fid));
      if (hit && (hit.canonical_name || hit.name)) pushName(hit.canonical_name || hit.name);
      else extraMissing.push({ name: String(fid), reason: 'unresolved_focus' });
    }

    const currentForms = {};
    for (const id of Object.keys(store.characters || {})) {
      const rec = store.characters[id];
      if (!rec || !rec.forms || !rec.selection) continue;
      const form = rec.forms[String(rec.selection.primary)];
      if (form && form.comment_pk) {
        const key = rec.canonical_name || rec.name || id;
        currentForms[key] = form.comment_pk;
        if (id !== key) currentForms[id] = form.comment_pk;
      }
    }


    const contentForPk = (pk) => {
      if (pk == null) return null;
      const key = String(pk);
      for (const c of catalog || []) {
        for (const f of (c && c.forms) || []) {
          if (f && String(f.comment_pk) === key) return f.content;
        }
      }
      for (const e of baseEntries) {
        const epk = (e && (e.comment_pk || Keys.commentPk(e))) || '';
        if (String(epk) === key || String(e && e.comment) === key) return e.content;
      }
      for (const id of Object.keys(store.characters || {})) {
        const rec = store.characters[id];
        for (const f of Object.values((rec && rec.forms) || {})) {
          if (f && String(f.comment_pk) === key) return f.content;
        }
      }
      return null;
    };

    const characterIdFor = (name) => {
      const n = String(name || '').trim();
      for (const c of catalog || []) {
        const names = [c && c.canonical_name, c && c.name].concat((c && c.aliases) || []);
        if (names.some(x => x && String(x) === n) && c.character_id) return String(c.character_id);
      }
      for (const id of Object.keys(store.characters || {})) {
        const rec = store.characters[id];
        if (id === n || (rec && (rec.canonical_name === n || rec.name === n))) return id;
      }
      return n;
    };

    let switchPlan;
    try {
      switchPlan = AutoSwitch.planAutoSwitch({
        chapter,
        sceneCharacters,
        influenceByCharacter,
        currentForms,
        manual,
        catalog,
        store
      });
    } catch (err) {
      result.chapter_switch_error = err && err.message ? err.message : String(err);
      return result;
    }

    const writer = {
      isWritable() {
        return ptr.lore_mode === 'clone' && !!(ptr.book && host.bookExists(ptr.book));
      },
      setEntryEnabled(comment_pk, enabled) {
        if (!enabled) return { ok: true };
        const item = ((switchPlan && switchPlan.switched) || []).find(s => String(s.comment_pk) === String(comment_pk));
        const name = (item && item.name) || '';
        const characterId = characterIdFor(name);
        const content = contentForPk(comment_pk);
        if (content == null && !item) return { ok: false, error: 'entry_not_found' };
        const rec = store.characters[characterId];
        let formId = null;
        if (rec && rec.forms) {
          for (const fid of Object.keys(rec.forms)) {
            if (String(rec.forms[fid].comment_pk) === String(comment_pk)) { formId = fid; break; }
          }
        }
        if (!formId) formId = String(comment_pk);
        Sidecar.setForm(store, characterId, {
          form_id: formId,
          comment_pk,
          content: content == null ? '' : content,
          copied_at: host.now ? host.now() : Date.now()
        }, { character_id: characterId, canonical_name: name || characterId });
        return Sidecar.switchForm(store, characterId, { primary: formId });
      }
    };

    const switchApplied = AutoSwitch.applyAutoSwitch(switchPlan, writer, {
      store,
      influenceByCharacter,
      manual,
      isStillValid: function (item) {
        return ArchiveProtection.stillValidForWrite({
          name: item && item.name,
          store,
          influenceByCharacter,
          manual,
          writer
        });
      }
    });
    if (switchApplied && switchApplied.applied && switchApplied.applied.length) {
      const recompiled = recompileAndWrite(chatId, store);
      result.clone_writes = (result.clone_writes || 0) + (recompiled.writes || 0);
      result.entries = recompiled.entries || result.entries;
    }
    const missing = ((switchPlan && switchPlan.missing) || []).concat(extraMissing);
    result.chapter_switch = {
      chapter,
      adapted: !!(switchPlan && switchPlan.adapted),
      switched: (switchPlan && switchPlan.switched) || [],
      unchanged: (switchPlan && switchPlan.unchanged) || [],
      protected: (switchPlan && switchPlan.protected) || [],
      missing,
      overflow: (switchPlan && switchPlan.overflow) || [],
      overflowNotice: (switchPlan && switchPlan.overflowNotice) || null,
      cap: switchPlan && switchPlan.cap,
      applied: switchApplied
    };
    if (switchPlan && switchPlan.overflowNotice) {
      const prev = banners.get(chatId) || [];
      const message = switchPlan.overflowNotice.message || switchPlan.overflowNotice;
      metrics.last_warning = message;
      banners.set(chatId, prev.concat([{ kind: 'chapter_switch_overflow', message }]));
    }
    if (switchPlan && switchPlan.protected && switchPlan.protected.length > 0) {
      const prev = banners.get(chatId) || [];
      banners.set(chatId, prev.concat([{
        kind: 'archive_protected',
        message: '已有独立条目或动态档案，本次未自动切换：' + switchPlan.protected.map(p => p.name).join('、')
      }]));
    }
    return result;
  }

  function designApi(explicit) {
    if (TavernApi && TavernApi.isUsable(explicit)) return explicit;
    if (explicit && (explicit.key || explicit.api_key || explicit.apiKey) && (explicit.url || explicit.endpoint)) return explicit;
    if (host && typeof host.readDesignApi === 'function') {
      try {
        const cfg = host.readDesignApi();
        if (TavernApi && TavernApi.isUsable(cfg)) return cfg;
        if (cfg && (cfg.key || cfg.api_key || cfg.apiKey) && (cfg.url || cfg.endpoint)) return cfg;
      } catch (_) {}
    }
    return null;
  }

  function rememberExclusions(store, rows, factIds) {
    const layer = store.plot_layer && typeof store.plot_layer === 'object'
      ? store.plot_layer
      : { exclusions: [] };
    const merged = Plot.mergeExclusions(layer.exclusions || [], []);
    const next = Plot.mergeExclusions(merged, (rows || []).map(row => ({
      ...row,
      fact_ids: row.fact_ids && row.fact_ids.length ? row.fact_ids : factIds
    })));
    store.plot_layer = { exclusions: next, fact_ids: factIds || layer.fact_ids || [] };
    return next;
  }

  function applyProfileSections(store, profile) {
    const id = profile.character_id;
    if (!store.characters[id]) return null;
    const rec = store.characters[id];
    const tid = rec.active_timeline || 'main';
    const prev = Compiler.normalizeDynamic((rec.dynamic && (rec.dynamic[tid] || rec.dynamic.main)) || {});
    const sections = profile.sections || {};
    const events = (prev.non_canon_events || []).slice();
    if (sections['经历'] && !events.includes(sections['经历'])) events.push(sections['经历']);
    const relationship = [prev.relationship, sections['人际关系']].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n');
    const personality = [prev.personality_delta, sections['特点'], sections['备注'] ? '【处境】' + sections['备注'] : ''].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n');
    Sidecar.setDynamic(store, id, {
      non_canon_events: events,
      relationship,
      personality_delta: personality
    }, tid);
    const note = [sections['经历'], sections['人际关系'], sections['特点'], sections['备注']].filter(Boolean).join('\n');
    rec.plot_overlay = rec.plot_overlay || {};
    if (note) rec.plot_overlay.profile_note = note;
    return id;
  }

  function applyEntryWrite(store, entry) {
    if (!entry || entry.action === 'keep' || !entry.character_id) return false;
    const rec = store.characters[entry.character_id];
    if (!rec) return false;
    rec.plot_overlay = rec.plot_overlay || { suppressed_fragments: [], replacement: '', disable_entry: false };
    const frags = [].concat(rec.plot_overlay.suppressed_fragments || [], entry.fragments || []);
    rec.plot_overlay.suppressed_fragments = frags.filter((v, i, a) => v && a.indexOf(v) === i);
    if (entry.action === 'replace' && entry.content) rec.plot_overlay.replacement = entry.content;
    if (entry.action === 'disable' && !entry.content) rec.plot_overlay.disable_entry = true;
    rec.plot_overlay.fact_ids = entry.fact_ids || rec.plot_overlay.fact_ids || [];
    Sidecar.bump(store);
    return true;
  }

  async function revisePlotDirection(chatId, request, api) {
    const scopeTicket = host.capture ? host.capture(chatId) : null;
    const req = request || {};
    const factIds = (req.settled_facts || []).map(fact => fact.fact_id).filter(Boolean);
    // 从 sidecar 注入有效行动与档案版本，作为必读输入。
    try {
      const store = loadSidecar(host, chatId);
      if (store) {
        const actions = [];
        const archives = {};
        const required = [];
        for (const cid of Object.keys(store.characters || {})) {
          const rec = store.characters[cid];
          const tid = rec.active_timeline || 'main';
          const list = Sidecar.actionList(store, cid, { includeVoided: false });
          for (const a of list) actions.push({ ...a, character_id: cid });
          archives[cid] = {
            timeline_id: tid,
            dynamic: JSON.parse(JSON.stringify((rec.dynamic && rec.dynamic[tid]) || {})),
            rev: store.rev || 0
          };
          if (list.length) required.push(cid);
        }
        req.effective_actions = actions;
        req.archive_version = store.rev != null ? store.rev : 0;
        req.character_archives = archives;
        if (!Array.isArray(req.required_characters) || !req.required_characters.length) {
          req.required_characters = required;
        }
      }
    } catch (e) { /* sidecar 不可用时保持缺项 */ }
    let design = { ok: false, reason: 'not_called', llm_calls: 0 };
    if (req.call_design) {
      const cfg = designApi(api);
      try {
        design = await Llm.designPlot(req, cfg, o.fetch);
        if(scopeTicket && !host.isCurrent(scopeTicket))return {ok:false,reason:'chat_scope_changed',llm_calls:1,cursor_advanced:false,floors_created:0};
      } catch (e) {
        design = { ok: false, reason: 'design_api_unavailable', llm_calls: 0 };
      }
      metrics.llm_calls += design.llm_calls || 0;
    }
    const review = Plot.validateDesignEdits(req, design.ok ? design.revision : null);
    const accepted = review.ok ? review.accepted : { brief_facts: [], future_summaries: [], worldbook: [], profile: [], sideline: null };
    const localRows = req.local_exclusions || [];
    const acceptedRows = (review.ok ? accepted.worldbook : []).map(entry => ({ ...entry, fact_ids: factIds }));
    const excluded = Plot.mergeExclusions(localRows, acceptedRows);
    const capped = Plot.capEntryWrites(review.ok ? accepted.worldbook : [], Plot.WRITE_CAP);
    const warnings = (review.warnings || []).concat(capped.warning ? [capped.warning] : []);
    let entryWrites = 0;
    let profileIds = [];
    const ptr = meta(chatId);
    if (ptr.lore_mode === 'clone' && ptr.book && host.bookExists(ptr.book)) {
      const store = loadSidecar(host, chatId);
      const hasApply = review.ok && Array.isArray(capped.apply) && capped.apply.length > 0;
      const hasProfile = review.ok && Array.isArray(accepted.profile) && accepted.profile.length > 0;
      const hasExclusions = Array.isArray(excluded) && excluded.length > 0;
      const hasFacts = Array.isArray(factIds) && factIds.length > 0;
      const hasRevision = hasApply || hasProfile || hasExclusions || hasFacts;
      if (hasRevision) {
        Sidecar.snapshot(store, 'plot_revision_before', host, { plot_fact_ids: factIds, segment_key: req.segment_key || null });
        rememberExclusions(store, excluded, factIds);
        if (review.ok) {
          for (const entry of capped.apply) {
            if (applyEntryWrite(store, { ...entry, fact_ids: factIds })) entryWrites += 1;
          }
          for (const profile of accepted.profile || []) {
            const applied = applyProfileSections(store, profile);
            if (applied) profileIds.push(applied);
          }
        }
        const overlays = Object.values(store.characters || {}).some(rec => rec && rec.plot_overlay);
        if (overlays || profileIds.length) recompileAndWrite(chatId, store);
        else persistSidecar(host, chatId, store);
      }
    }
    if (capped.warning) {
      metrics.last_warning = capped.warning.message;
      const prev = banners.get(chatId) || [];
      banners.set(chatId, prev.concat([{ kind: 'auto_toggle_cap', message: capped.warning.message }]));
    }
    return {
      ok: !!(design.ok && review.ok),
      reason: !design.ok ? (design.reason || 'design_unavailable') : review.reason,
      accepted: review.ok ? accepted : { brief_facts: [], future_summaries: [], worldbook: [], profile: [], sideline: null },
      rejected: review.rejected || [],
      excluded_keys: excluded,
      warnings,
      llm_calls: design.llm_calls || 0,
      cursor_advanced: false,
      floors_created: 0,
      scene_continues: true,
      entry_writes: entryWrites,
      cap_deferred: capped.deferred.length,
      profile_ids: profileIds
    };
  }

  function rollbackPlotRevisions(chatId, spec) {
    const ids = new Set((spec && spec.fact_ids) || []);
    if (!ids.size) return { ok: true, rolled: false, llm_calls: 0, cursor_advanced: false, floors_created: 0 };
    const store = loadSidecar(host, chatId);
    const snaps = (store.snapshots || []).filter(row => row && !row.voided && (row.plot_fact_ids || []).some(id => ids.has(id)));
    if (!snaps.length) return { ok: true, rolled: false, reason: 'no_plot_snapshot', llm_calls: 0, cursor_advanced: false, floors_created: 0 };
    const target = snaps[0];
    const targetAt = (store.snapshots || []).findIndex(row => row && row.id === target.id);
    const result = Sidecar.rollback(store, target.id);
    if (!result.ok) return result;
    (store.snapshots || []).forEach((row, index) => {
      if (!row || index <= targetAt) return;
      if ((row.plot_fact_ids || []).some(id => ids.has(id)) || (row.plot_fact_ids || []).length) row.voided = true;
    });
    const ptr = meta(chatId);
    if (ptr.lore_mode === 'clone' && ptr.book && host.bookExists(ptr.book)) recompileAndWrite(chatId, store);
    else persistSidecar(host, chatId, store);
    return { ...result, rolled: true, snapshot_id: target.id, cursor_advanced: false, floors_created: 0 };
  }

  async function summarizeIntoProfile(chatId, characterId, input, api) {
    const scopeTicket = host.capture ? host.capture(chatId) : null;
    const before = snapshot(chatId, 'pre_summarize');
    const store = loadSidecar(host, chatId);
    const rec = store.characters[characterId];
    const existing = rec && rec.selection && rec.forms[rec.selection.primary]
      ? Schema.toStructured(rec.forms[rec.selection.primary].content)
      : {};
    const result = await Llm.summarizeChat({
      ...(input || {}),
      character_id: characterId,
      canonical_name: (rec && rec.canonical_name) || characterId,
      existing_profile: existing
    }, designApi(api), o.fetch);
    metrics.llm_calls += result.llm_calls || 0;
    if(scopeTicket && !host.isCurrent(scopeTicket))return {ok:false,reason:'chat_scope_changed',unchanged:true,llm_calls:1};
    if (!result.ok) return { ...result, unchanged: true, snapshot_id: before.snapshot_id };
    const serialized = Schema.fromStructured(result.sections, existing._preamble || ((rec && rec.canonical_name) ? '# ' + rec.canonical_name : ''));
    // Summarizer updates the dynamic-facing compiled view by writing the
    // structured sections back onto the primary form's experiences via the
    // dynamic layer where possible; the returned 14-section body is stored
    // as the compiled target and the primary form text remains the immutable
    // base unless the caller also requested a form rewrite.
    if (result.sections['经历'] || result.sections['人际关系'] || result.sections['特点']) {
      Sidecar.setDynamic(store, characterId, {
        non_canon_events: result.sections['经历'] ? [result.sections['经历']] : [],
        relationship: result.sections['人际关系'] || '',
        personality_delta: result.sections['特点'] || ''
      }, rec && rec.active_timeline);
    }
    rec && (rec.last_summary = { sections: result.sections, serialized, at: host.now ? host.now() : Date.now() });
    const compiled = recompileAndWrite(chatId, store);
    return { ok: true, sections: result.sections, snapshot_id: before.snapshot_id, llm_calls: result.llm_calls, ...compiled };
  }

  async function mergeTimelines(chatId, characterId, input, api) {
    const scopeTicket = host.capture ? host.capture(chatId) : null;
    const before = snapshot(chatId, 'pre_merge');
    const store = loadSidecar(host, chatId);
    const rec = store.characters[characterId];
    if (!rec) return { ok: false, reason: 'character_not_in_clone', llm_calls: 0, snapshot_id: before.snapshot_id };
    const fromId = (input && input.from_timeline) || rec.active_timeline || 'main';
    const toId = (input && input.to_timeline) || 'main';
    const primary = rec.forms[rec.selection.primary] || Object.values(rec.forms || {})[0];
    const result = await Llm.mergeTimelines({
      character_id: characterId,
      canonical_name: rec.canonical_name,
      from_timeline: fromId,
      to_timeline: toId,
      target_profile: input && input.target_profile || (primary ? Schema.toStructured(primary.content) : {}),
      source_profile: input && input.source_profile || {},
      dynamic_layer: rec.dynamic[fromId] || rec.dynamic.main
    }, designApi(api), o.fetch);
    metrics.llm_calls += result.llm_calls || 0;
    if(scopeTicket && !host.isCurrent(scopeTicket))return {ok:false,reason:'chat_scope_changed',unchanged:true,llm_calls:1};
    if (!result.ok) {
      // Parse failure: hashes stay unchanged (we snapshotted but did not apply).
      return { ...result, unchanged: true, snapshot_id: before.snapshot_id };
    }
    Sidecar.setDynamic(store, characterId, {
      ...(rec.dynamic[fromId] || {}),
      personality_delta: result.sections['特点'] || (rec.dynamic[fromId] && rec.dynamic[fromId].personality_delta) || '',
      relationship: result.sections['人际关系'] || (rec.dynamic[fromId] && rec.dynamic[fromId].relationship) || '',
      non_canon_events: result.sections['经历'] ? [result.sections['经历']] : ((rec.dynamic[fromId] && rec.dynamic[fromId].non_canon_events) || [])
    }, toId);
    rec.active_timeline = toId;
    rec.last_merge = { sections: result.sections, at: host.now ? host.now() : Date.now() };
    const compiled = recompileAndWrite(chatId, store);
    return { ok: true, sections: result.sections, snapshot_id: before.snapshot_id, llm_calls: result.llm_calls, ...compiled };
  }

  function attachArchiveSummaryPrompt(chatId, promptPayload) {
    const payload=promptPayload;
    if (!payload) return promptPayload;
    const messages=Array.isArray(payload)?payload:(payload.chat||payload.messages||[]);
    const contains=text=>typeof text==='string'&&text.includes('【独立角色记忆名单】');
    if (contains(payload.prompt)||contains(payload.text)||(Array.isArray(messages) && messages.some(m=>m?.role!=='user'&&contains(m?.content))))return payload;
    const block=independentMemoryPrompt(chatId);
    if (!block) return promptPayload;
    if (Array.isArray(payload.chat)) payload.chat.push({role:'system',content:block});
    else if(Array.isArray(payload.messages))payload.messages.push({role:'system',content:block});
    else if(Array.isArray(payload))payload.push({role:'system',content:block});
    else if(typeof payload.prompt==='string')payload.prompt+='\n\n'+block;
    else if(typeof payload.text==='string')payload.text+='\n\n'+block;
    else payload.prompt=block;
    return payload;
  }
  function independentMemoryPrompt(chatId) {
    if(host.isReady&&!host.isReady(chatId))return '';
    const store=loadSidecar(host,chatId);
    reconcileMemory(chatId,false,store);
    const targets=independentTargets(chatId,store);
    if(!targets.length)return '';
    const identity=host.identity?.(),chat=identity?.context?.chat||[];
    const selected=Recall.select(targets,chat);
    const records=targets.map((rec,index)=>{
      const active=rec.dynamic?.[rec.active_timeline||'main']||{};
      return {character_id:rec.character_id,name:rec.canonical_name,好感:affinityScore(rec),好感上限:100,...selected[index],
        relationship:active.relationship||'',notes:active.notes||''};
    });
    const lines=[
      '【独立角色记忆名单】',JSON.stringify(records),
      '回复底部当前情况只写本轮状态，不累积历史流水账；时间、当前事件和下一步合计最多100字。好感与角色记忆在后面各自另起一行，不算入这100字。',
      '生成本次正文时同时完成记忆提炼。每人每轮最多一条，生成时尽量控制在30字内。超过30字也原样保存，不截断、不丢弃；只要有确定的新增持久事实就用30字内短句记录，不因篇幅限制漏记。正文长度不受影响。可见摘要与隐藏记忆填写同一短句。',
      '好感表示名单角色对玩家本人当前的好感（0至100），仅供演出参考。仅按本轮已发生的双方互动判断：未互动、客套或没有增进为0，普通积极接触1–2，明确帮助或信任3–4，重大关系推进5。不能因重复描述或开局补录再次加分。不影响角色立场、意愿和既有事实。',
      '在 memory_updates 或 ARK_ARCHIVE_SUMMARY 的对应角色对象中写整数 affinity_delta（0到5）。只增加好感、没有新记忆时可只写 character_id 和 affinity_delta。',
      '名单中本轮实际出场或受到互动影响的角色，在结尾当前情况内各写一行“好感｜姓名：本轮结算值/100（本轮+增量）”。结算值为名单当前好感加本轮0至5点，最多100；没有增进写+0。此行用于玩家查看，持久记录仍以隐藏控制字段为准。未出场角色不列出。',
      '只检查名单中的角色是否在当前对话中出现或受到本轮行动影响。只记录聊天中实际发生的事实、称呼、关系、约定和持续影响。剧情参考资料、未来安排和未发生的台词不能当作记忆。',
      '有新记忆时，在回复结尾的“当前情况”中附带“角色记忆｜姓名：应记入的内容”，每位角色单独一行。没有新事实则不添加这一栏，也不反复复述同一记忆。',
      '同一条回复的 ark_turn 控制块中加入 memory_updates:[{character_id:"名单中的ID",memory:"对应的新增记忆"}]。无更新时使用空数组。若当前没有剧情控制块，则在回复最后附 <!--ARK_ARCHIVE_SUMMARY {"characters":[{"character_id":"名单中的ID","sections":{"经历":"新增记忆"}}]} -->。',
      '上面的格式对象还须填写 affinity_delta:0至5。即使只有好感变化、没有新增记忆，也须输出该角色对象；不可只在可见好感行中写增量。纯格式例：{"character_id":"名单中的ID","affinity_delta":2,"sections":{"经历":"本轮确已发生的持久变化"}}。例句不是事实，不可照抄为记忆。没有新记忆时省略sections；没有好感变化时affinity_delta为0。',
      '若本轮已明确改变基础条目中的当前状态，可在该角色 memory_updates 中附 profile_changes:[{from:"基础资料中需要更新的完整原句",to:"保留历史并反映当前状态的新句",evidence:"本轮可见正文中的原句证据"}]。仅限确实完成且没有歧义的变化。传闻、猜测、计划不能改成完成。手工锁定的资料只由玩家编辑。',
      '本轮提取的独立记忆先暂存，下一次AI回复成功完成后才入账。本轮不得描述为已写入世界书。',
      '每位角色每条记忆以30字内为生成目标，超长时完整保留，通常一句，只写本轮持久变化，主体、条件和结果明确。客套、重复描述、计划未完成、没有新变化时记零条。不得为缩短而丢失否定、传闻和知情边界。不要复述对白或场景描写。',
      '已保存的早期事实继续有效；没有被明确改变的雇佣关系、身份、承诺与认识经过不可因切幕而消失。'
    ];
    if(selected.some(row=>row.omitted))lines.push('remembered 仅列出与本轮相关的记忆，omitted 为其余条数。未列出不代表遗忘、否认或允许自行补写。');
    const needOpening=targets.filter(rec=>!rec.memory_opening_checked && !Object.keys(rec.memory_contributions||{}).length);
    if(needOpening.length) {
      const start=chat.findIndex(m=>m?.is_user===true);
      if(start>=0) {
        const opening=chat.slice(start,start+2).filter(m=>m&&!m.is_system).map(m=>({
          role:m.is_user?'user':'assistant',
          text:Recall.visibleText(m.mes).slice(0,3000)
        }));
        const ids=needOpening.map(rec=>rec.character_id);
        offeredOpenings.set(identity?.key||chatId,{ids,initial:memorySourceHash(chat[start])});
        if(offeredOpenings.size>32)offeredOpenings.delete(offeredOpenings.keys().next().value);
        lines.push('首次建档补录依据：以下是本聊天最早的真实互动。仅为这些角色补录已发生的持久事实，和本轮新增事实合并写入，不重演开场。'+JSON.stringify(ids),JSON.stringify(opening));
      }
    }
    return lines.join('\n');
  }
  function onVisibleGenerationComplete(chatId, info) {
    const opts = info || {};
    const source = opts.source;
    if (SummaryIngest && typeof SummaryIngest.isInternalSource === 'function' && SummaryIngest.isInternalSource(source)) {
      return { ok: true, skipped: true, reason: 'internal_source' };
    }
    const rawText = typeof opts.rawText === 'string' ? opts.rawText : '';
    const messageId = opts.messageId;
    const swipeId = opts.swipeId;
    const branchId = opts.branchId;
    const store = loadSidecar(host, chatId),dirtyIds=new Set();
    let reconciled=false;
    if(source==='visible'&&rawText.trim()){
      const message=host.identity?.().context?.chat?.[Number(messageId)];
      if(message&&message.is_user!==true&&message.is_system!==true){
        message.extra||={};message.extra.ark_memory_reply_complete=memorySourceHash(message);
        reconciled=reconcileMemory(chatId,false,store,dirtyIds).changed>0;
      }
    }
    const idemKey = Sidecar.actionKey(chatId, messageId, branchId, swipeId);

    const targets=independentTargets(chatId,store);
    if(!targets.length){
      if(reconciled)writeMemoryChanges(chatId,store,dirtyIds);
      return {ok:true,skipped:true,reason:'no_independent_characters'};
    }
    const identity=host.identity?.(),scope=identity?.key||chatId;
    const offered=offeredOpenings.get(scope);
    if(offered && source==='visible' && identity?.chat===chatId && rawText.trim()) {
      const messages=identity.context?.chat||[],reply=messages[Number(messageId)];
      const initial=messages.find(m=>m?.is_user===true);
      if(reply&&!reply.is_user&&!reply.is_system&&reply.mes===rawText&&initial&&memorySourceHash(initial)===offered.initial) {
        for(const id of offered.ids)if(store.characters[id])store.characters[id].memory_opening_checked=true;
        offeredOpenings.delete(scope);
      }
    }
    let parsed = (SummaryIngest && typeof SummaryIngest.parseArchiveSummary === 'function')
      ? SummaryIngest.parseArchiveSummary(rawText,{allowedCharacterIds:targets.map(t=>t.character_id)})
      : { ok: false, reason: 'no_parser' };

    // Visible memory lines are also a supported contract, restricted to the manual list.
    if (!parsed.ok) {
      const visible=rawText.replace(/<wave_plan>[\s\S]*?<\/wave_plan>/g,'')
        .replace(/<ark_turn>[\s\S]*?<\/ark_turn>/g,'').replace(/<!--[\s\S]*?-->/g,'');
      const characters=[];
      for(const rec of targets) {
        const name='(?:'+[...new Set([rec.canonical_name,...(rec.aliases||[])])].map(value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')';
        const re=new RegExp('(?:^|\\n)[ \\t>*-]*角色记忆\\s*[｜|]\\s*'+name+'(?:\\*\\*)?\\s*[：:]\\s*([^\\n]+)','g');
        const memories=[...visible.matchAll(re)].map(m=>m[1].trim()).filter(Boolean);
        if(memories.length)characters.push({character_id:rec.character_id,sections:{'经历':memories.join('\n')}});
      }
      if(characters.length)parsed={ok:true,characters};
    }

    if (!parsed || !parsed.ok) {
      Sidecar.markSyncGap(store, '__global__', { reason: (parsed && parsed.reason) || 'missing_summary', messageId, branchId });
      writeMemoryChanges(chatId,store,dirtyIds);
      return { ok: false, reason: (parsed && parsed.reason) || 'missing_summary', syncGap: true };
    }

    const entries = Array.isArray(parsed.characters) ? parsed.characters : [];
    const known = new Set(targets.map(t=>t.character_id));
    let changed = 0;
    let appended = 0;
    let rejected = 0, overLimit = 0, shortened = 0;
    const scored=new Set(), recorded=new Set();
    const current = host.identity?.();
    const visibleMessage = source==='visible' && current?.chat===chatId && messageId!=null
      ? current.context?.chat?.[Number(messageId)] : null;

    for (const entry of entries) {
      if (!entry || !entry.character_id) { rejected++; continue; }
      const id = entry.character_id;
      if (!known.has(id)) { rejected++; continue; }
      if (!scored.has(id) && entry.affinity_delta && visibleMessage?.mes===rawText && !visibleMessage.is_user && !visibleMessage.is_system &&
          visibleMessage.extra?.ark_memory_reply_complete===memorySourceHash(visibleMessage)) {
        recordAffinity(store.characters[id],visibleMessage,Number(messageId),entry.affinity_delta);scored.add(id);
      }
      if (entry.no_change) continue;

      const sections = entry.sections || {};
      const ch = Sidecar.ensureCharacter(store, id);
      if (!ch) { rejected++; continue; }
      if (!ch.dynamic) ch.dynamic = {};
      let patch = {};
      let touched = false;
      for (const k of ['经历', '人际关系', '特点', '备注']) {
        if (sections[k] != null && String(sections[k]).length) {
          patch[k] = String(sections[k]);
          touched = true;
        }
      }
      if (touched && !recorded.has(id)) {
        recorded.add(id);
        ch.memory_base ||= JSON.parse(JSON.stringify(ch.dynamic||{}));
        ch.memory_contributions ||= {};
        const sourceMessage=host.identity?.().context?.chat?.[Number(messageId)];
        const sourceId=sourceMessage ? sourceIdFor(sourceMessage) : null;
        const key=sourceId?chatId+'|source:'+sourceId+'|'+branchId+'|'+swipeId:Sidecar.actionKey(chatId,messageId,branchId,swipeId);
        if((ch.memory_contributions[key]?.active!==false||ch.memory_contributions[key]?.pending_refinement||ch.memory_contributions[key]?.pending_commit) &&
          JSON.stringify(ch.memory_contributions[key]?.sections)===JSON.stringify(patch))continue;
        if(ch.memory_deleted?.[key]===true||ch.memory_deleted?.[key]===JSON.stringify(patch))continue;
        if(ch.memory_deleted)delete ch.memory_deleted[key];
        const profileChanges=[];
        try{
          const control=rawText.match(/<ark_turn>([\s\S]*?)<\/ark_turn>/);
          const updates=control?JSON.parse(control[1]).memory_updates:[];
          const visible=rawText.replace(/<ark_turn>[\s\S]*?<\/ark_turn>/g,'').replace(/<!--[\s\S]*?-->/g,'');
          for(const update of updates||[])if(String(update.character_id)===String(id))for(const change of update.profile_changes||[]){
            if(typeof change.from==='string'&&change.from.length>=4&&typeof change.to==='string'&&change.to.trim()&&change.to.length<2000&&
              typeof change.evidence==='string'&&change.evidence.length>=4&&visible.includes(change.evidence))profileChanges.push({from:change.from,to:change.to,evidence:change.evidence});
          }
        }catch(_){}
        const replacesLive=ch.memory_contributions[key]?.active===true;
        ch.memory_contributions[key]={message_id:messageId,branch_id:branchId,swipe_id:swipeId,sections:patch,profile_changes:profileChanges,active:source!=='visible',pending_refinement:false,
          deferred_memory:source==='visible',pending_commit:source==='visible',
          ...(sourceMessage?{source_id:sourceId,source_hash:memorySourceHash(sourceMessage)}:{})};
        // Existing groups remain valid for unchanged sources.
        if(source!=='visible'||replacesLive){rebuildMemory(store,id);dirtyIds.add(id);}
        changed++;
      }

      const acts = Array.isArray(entry.actions) ? entry.actions : [];
      for (const act of acts) {
        if (!act) continue;
        const rec = {
          situation: act.situation != null ? String(act.situation) : '',
          behavior: act.behavior != null ? String(act.behavior) : '',
          result: act.result != null ? String(act.result) : '',
          message_id: messageId,
          branch_id: branchId,
          swipe_id: swipeId,
          snapshot_id: opts.snapshotId,
          idempotency_key: idemKey + '|' + id + '|' + appended
        };
        const before = Sidecar.actionList(store, id).length;
        Sidecar.appendAction(store, id, rec);
        if (Sidecar.actionList(store, id).length > before) appended++;
      }
    }

    Sidecar.setProcessedPosition(store, '__global__', {
      messageId, branchId, swipeId, idempotency_key: idemKey, at: Date.now()
    });
    Sidecar.clearSyncGap(store, '__global__');

    try {
      const written = writeMemoryChanges(chatId,store,dirtyIds);
      if (!written.ok) return { ok:false, reason:written.reason || 'memory_write_failed', changed, appended, rejected };
    } catch (e) { return { ok:false, reason:'memory_write_failed', error:e.message }; }
    return { ok: true, changed, appended, rejected, overLimit, shortened, idempotency_key: idemKey };
  }

  function invalidateArchiveContributions(chatId, info) {
    const opts = info || {};
    const store = loadSidecar(host, chatId);
    const chars = Sidecar.characterList(store) || [];
    let voided = 0;
    for (const ch of chars) {
      if (!ch) continue;
      const id = ch.id || ch.character_id;
      if (!id) continue;
      if (opts.messageId != null) {
        voided += Sidecar.invalidateActionsByMessage(store, id, opts.messageId);
      }
      if (opts.afterSnapshotId != null) {
        voided += Sidecar.invalidateActionsAfterRollback(store, id, { afterSnapshotId: opts.afterSnapshotId });
      }
      let memoryChanged = false;
      for (const item of Object.values(ch.memory_contributions || {})) {
        if (opts.messageId != null && String(item.message_id) === String(opts.messageId) && item.active !== false) {
          item.active = false;
          memoryChanged = true;
          voided++;
        }
      }
      if (memoryChanged) rebuildMemory(store, id);
    }
    persistSidecar(host, chatId, store);
    try { recompileAndWrite(chatId, store); } catch (e) { /* keep silent */ }
    return { ok: true, voided };
  }

  const plugin = {
    host, metrics, banners,
    onChatChanged, enableCloneMode, disableCloneMode, shouldNoopBaseFlush, getStatus,
    upsertCharacterForm, switchForm, setDynamicLayer, snapshot, rollback, applyStoryCharacters,
    createIndependentMemory, independentTargets, independentMemoryPrompt,
    memoryDetails, memorySummary, memoryStamp, portraitForms:Recall.portraitForms, affinityScore, editIndependent, reconcileMemory, compressIndependent,
    copyFormFromBase, filterOutboundPrompt, autoToggleForSegment,
    archiveProtection: ArchiveProtection,
    summarizeIntoProfile, mergeTimelines, revisePlotDirection, rollbackPlotRevisions,
    attachArchiveSummaryPrompt, onVisibleGenerationComplete, invalidateArchiveContributions,
    loadSidecar: chatId => loadSidecar(host, chatId),
    compileBook: chatId => Compiler.compileBook(Sidecar.characterList(loadSidecar(host, chatId))),
    recompileAndWrite
  };
  return plugin;
}

function createMemoryHost(options) {
  const o = options || {};
  const books = new Map(); // name -> entries
  const lore = new Map(); // chatId -> book name
  const meta = new Map();
  const sidecars = new Map();
  const baseName = o.baseName || 'base-worldbook';
  const baseEntries = Array.isArray(o.baseEntries) ? o.baseEntries.map(e => JSON.parse(JSON.stringify(e))) : [];
  books.set(baseName, baseEntries.map(e => JSON.parse(JSON.stringify(e))));
  const metrics = { base_writes: 0, book_creates: 0, lore_binds: 0 };
  return {
    metrics, books, lore, meta, sidecars, baseName,
    now: o.now || (() => Date.now()),
    chatId: () => o.chatId || 'chat_a',
    listBooks: () => [...books.keys()],
    bookExists: name => books.has(name),
    createBook(name, entries) {
      if (name === baseName) { metrics.base_writes += 1; }
      else metrics.book_creates += 1;
      books.set(name, Array.isArray(entries) ? entries.map(e => JSON.parse(JSON.stringify(e))) : []);
    },
    readBook(name) {
      const rows = books.get(name);
      return rows ? rows.map(e => JSON.parse(JSON.stringify(e))) : null;
    },
    writeBook(name, entries) {
      if (name === baseName) metrics.base_writes += 1;
      books.set(name, Array.isArray(entries) ? entries.map(e => JSON.parse(JSON.stringify(e))) : []);
    },
    deleteBook(name) {
      if (name === baseName) return false;
      return books.delete(name);
    },
    getChatLore: chatId => lore.get(chatId) || null,
    setChatLore(chatId, name) { metrics.lore_binds += 1; if (name == null) lore.delete(chatId); else lore.set(chatId, name); },
    getBaseBookName: () => baseName,
    readBaseBook: () => (books.get(baseName) || []).map(e => JSON.parse(JSON.stringify(e))),
    hashBaseBook: () => Hash.hashEntries(books.get(baseName) || []),
    readStoryMeta: chatId => meta.get(chatId) || { lore_mode: 'baseline', book: null, sidecar_rev: 0 },
    writeStoryMeta(chatId, ptr) { meta.set(chatId, { ...LoreBind.pointerOf(meta.get(chatId)), ...ptr }); },
    readSidecar: chatId => sidecars.has(chatId) ? JSON.parse(JSON.stringify(sidecars.get(chatId))) : null,
    writeSidecar(chatId, data) { sidecars.set(chatId, JSON.parse(JSON.stringify(data))); }
  };
}

const api = {
  createCopyWorldbookPlugin, createMemoryHost,
  resolveChapter, STORY_CHAPTER,
  Schema, Hash, Keys, Compiler, Sidecar, LoreBind, PromptFilter, AutoToggle, AutoSwitch, Llm, Plot, TavernApi
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.__ARK_COPY_WORLDBOOK_FACTORY__ = api;
