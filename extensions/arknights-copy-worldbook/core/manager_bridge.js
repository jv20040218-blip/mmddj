'use strict';
const CharacterNames=require('./character_names');
function buildCatalog(data, rows) {
  const byUid=new Map(rows.map(e=>[String(e.uid),e])),used=new Set();
  const actors=data?.actorById ? Object.values(data.actorById)
    : [...(data?.actors?.actors || []), ...(data?.actors?.generic_actors || [])];
  const records=actors.map(CharacterNames.actor).map(actor=>{
    const all=[].concat(actor.states||[],actor.profile_variants||[]).map(f=>{
      const e=byUid.get(String(f.entry_id));if(!e)return null;used.add(String(e.uid));
      return {...e,entry_id:e.uid,source_uid:e.uid,form_id:String(e.uid),comment_pk:e.comment||e.name,label:f.label||e.comment,keys:e.keys||e.key||[],enabled:e.enabled??!e.disable};
    }).filter(Boolean);
    const generic=all.filter(f=>!/[（(]剧情[·・]/.test(f.comment_pk)),chapter=all.filter(f=>/[（(]剧情[·・]/.test(f.comment_pk));
    const defaults=generic.filter(f=>f.enabled),preferred=defaults.length===1?defaults[0]:generic.find(f=>String(f.entry_id)===String(actor.timeline_default_entry??actor.default_entry));
    generic.sort((a,b)=>Number(b===preferred)-Number(a===preferred));
    return {...actor,character_id:actor.actor_id,forms:generic,chapter_entries:chapter,default_form:preferred||null};
  });
  for(const e of rows){
    if(used.has(String(e.uid)))continue;
    const pk=(e.comment||e.name||'').trim(),match=pk.match(/^\[角色\]\s*[:：]\s*(.+?)(?:[（(](.*)[）)])?$/);
    if(!match)continue;
    const name=CharacterNames.displayName(match[1].trim());let rec=records.find(a=>a.canonical_name===name);
    if(!rec){rec={actor_id:'native_'+e.uid,character_id:'native_'+e.uid,canonical_name:name,aliases:[name],forms:[],chapter_entries:[],default_form:null};records.push(rec);}
    const form={...e,entry_id:e.uid,source_uid:e.uid,form_id:String(e.uid),comment_pk:pk,label:match[2]||pk,keys:e.key||e.keys||[],enabled:e.enabled??!e.disable};
    if(/剧情[·・]/.test(match[2]||''))rec.chapter_entries.push(form);else{rec.forms.push(form);if(form.enabled&&!rec.default_form)rec.default_form=form;}
  }
  for(const rec of records)for(const f of rec.chapter_entries)f.chapter=(f.comment_pk.match(/[（(]剧情[·・]([^·・]+)[·・]/)||[])[1]||'';
  const unique = new Map();
  for (const rec of records) {
    const old = unique.get(rec.canonical_name);
    if (!old) { unique.set(rec.canonical_name, rec); continue; }
    for (const key of ['forms', 'chapter_entries']) {
      const ids = new Set(old[key].map(f => f.form_id));
      old[key].push(...rec[key].filter(f => !ids.has(f.form_id)));
    }
    old.default_form ||= rec.default_form;
  }
  return [...unique.values()];
}
function createManager(plugin, host) {
  let actors = [], baseByUid = new Map(), catalog = [], dataVersion = null, storyState = null, runtimeData = null;
  let baseRevision = -1;
  const operations = new Map();
  async function syncBook(chat,manual) {
    const initial = host.identity().key;
    await host.prepare(chat);
    if (host.identity().key !== initial) throw Error('存档已切换');
    const ptr = host.readStoryMeta(chat), bound=host.getChatLore(chat);
    if (bound && bound !== ptr.book) throw Error('本聊天已绑定另一世界书，保留原绑定');
    if (ptr.book && ptr.lore_mode !== 'clone') {
      if(manual)throw Error('请先启用本档专属世界书');
      return manager.currentSave();
    }
    if (manual || !host.hasSnapshot(chat)) {
      // Preexisting sparse saves had the release catalog. Never import later master edits on reopen.
      const pin = !manual && ptr.book ? host.releaseSnapshot() : await host.fetchSnapshot(chat);
      if (host.identity().key !== initial) throw Error('存档已切换');
      const old = new Map(host.readBaseBook().map(e=>[String(e.uid),e]));
      if (!ptr.book) plugin.enableCloneMode(chat);
      host.setSnapshot(chat,pin);
      refreshCatalog();
      if (manual) {
        const store=plugin.loadSidecar(chat);
        let changed=false;
        for (const rec of Object.values(store.characters || {})) {
          if(rec.memory_enabled || plugin.archiveProtection.hasIndependentEntry(rec)) continue;
          for(const form of Object.values(rec.forms || {})) {
            const key=String(form.source_uid ?? form.entry_id), source=baseByUid.get(key);
            if(!source || !old.has(key) || source.comment !== form.comment_pk && old.get(key).comment !== form.comment_pk) continue;
            // Preserve a copied form with locally edited prose.
            if (form.content !== old.get(key).content && form.content !== source.content) continue;
            if(form.content===source.content && form.comment_pk===source.comment && JSON.stringify(form.keys)===JSON.stringify(source.keys)) continue;
            const prior=form.comment_pk;
            Object.assign(form,{content:source.content,comment_pk:source.comment,keys:source.keys,content_hash:require('./hash').hashContent(source.content)});
            if(form.label===prior)form.label=source.comment;
            changed=true;
          }
        }
        if(changed){store.rev++;const result=plugin.recompileAndWrite(chat,store);if(!result.ok)throw Error('普通角色资料更新失败');}
      }
    } else refreshCatalog();
    plugin.onChatChanged(chat); plugin.reconcileMemory(chat);
    await host.flush();
    if(host.identity().key!==initial)throw Error('存档已切换');
    return manager.currentSave();
  }
  function openBook(chat,manual=false) {
    const key=host.identity().key, previous=operations.get(key);
    if(previous && !manual)return previous;
    const next=(previous || Promise.resolve()).catch(()=>{}).then(()=>{
      if(host.identity().key!==key)throw Error('存档已切换');
      return syncBook(chat,manual);
    }).finally(()=>{if(operations.get(key)===next)operations.delete(key);});
    operations.set(key,next);return next;
  }
  function refreshCatalog(force=false) {
    const rev=host.baseRevision?.() ?? 0;
    if(!force && baseRevision===rev && baseByUid.size)return;
    baseByUid=new Map(host.readBaseBook().map(e=>[String(e.uid),e]));
    catalog=buildCatalog(runtimeData,[...baseByUid.values()]); actors=catalog;
    baseRevision=rev;
    host.readCatalog=()=>catalog;
  }
  let storyMembers = new Map();
  const context = () => { const chat = host.chatId(); return { chat, store: plugin.loadSidecar(chat) }; };
  function nativeCharacters() {
    const chat = host.chatId();
    const pointer = host.readStoryMeta(chat);
    if (!pointer.book) return [];
    const rows = host.readUnmanagedBook?.(pointer.book) ??
      (host.readBook(pointer.book) || []).filter(e => !e.character_id && !e.actor_id);
    return buildCatalog(null, rows).map(a => ({ ...a, native_entry: true }));
  }
  function currentCatalog() {
    refreshCatalog();
    const result=actors.map(a=>({...a,forms:a.forms.slice(),native_forms:[]}));
    for (const extra of nativeCharacters()) {
      const actor=result.find(a=>a.canonical_name===extra.canonical_name);
      if (!actor) result.push({...extra,native_forms:extra.forms});
      else {
        actor.native_forms=extra.forms;
        actor.forms.push(...extra.forms.filter(f=>!actor.forms.some(old=>old.form_id===f.form_id)));
      }
    }
    return result;
  }
  const find = name => {
    const actor = currentCatalog().find(a =>
      (a.canonical_name === CharacterNames.displayName(name) || a.actor_id === name) && (a.forms.length || a.chapter_entries.length));
    if (actor) return actor;
    const { store } = context();
    const entry = Object.entries(store.characters || {}).find(([id, rec]) => id === name || rec.canonical_name === CharacterNames.displayName(name));
    return entry ? { ...entry[1], actor_id: entry[0], forms: Object.values(entry[1].forms || {}), chapter_entries: [] } : null;
  };
  function forms(actor) {
    const byUid = baseByUid;
    return [].concat(actor.states || [], actor.profile_variants || []).map(f => {
      const entry = byUid.get(String(f.entry_id)); return entry ? { ...f, ...entry, form_id: String(f.entry_id), entry_id: f.entry_id,
        source_uid: f.entry_id, comment_pk: entry.comment || entry.name, label: f.label || entry.comment, keys: entry.keys || entry.key || [] } : null;
    }).filter(Boolean);
  }
  const manager = {
    setData(data) {
      if(runtimeData && dataVersion === data?.data_version && baseByUid.size){refreshCatalog();return;}
      runtimeData = data; dataVersion=data?.data_version;
      refreshCatalog(true);
      storyMembers = new Map();
      const routes = Array.isArray(data.routes) ? data.routes : data.routes?.routes || [];
      const scenes = data.sceneById || Object.fromEntries((data.scenes?.scenes || []).map(s => [s.scene_id, s]));
      for (const route of routes) {
        let members = storyMembers.get(route.story_id);
        if (!members) { members = new Set(); storyMembers.set(route.story_id, members); }
        for (const id of route.focus_actor_ids || []) members.add(id);
        for (const id of route.ordered_scene_ids || []) for (const actor of scenes[id]?.focus_actor_ids || []) members.add(actor);
      }
      for (const node of data.corpus?.nodes || []) {
        let members = storyMembers.get(node.story_id);
        if (!members) { members = new Set(); storyMembers.set(node.story_id, members); }
        for (const name of node.speakers || []) members.add(name);
      }
      host.readCatalog=()=>catalog;
    },
    openCurrent(chat) { return openBook(chat); },
    reloadMainBook() { return openBook(host.chatId(),true); },
    setStoryContext(state) { storyState = state; },
    syncStory(state) {
      storyState = state;
      if (!state?.active_route) return { ok: true, skipped: true };
      const route = runtimeData?.routeById?.[state.active_route.route_id] ||
        (runtimeData?.routes?.routes || []).find(r => r.route_id === state.active_route.route_id);
      if (!route) return { ok: false, reason: 'story_route_missing' };
      const story = runtimeData.storyById?.[route.story_id] ||
        (runtimeData.catalog?.stories || []).find(s => s.story_id === route.story_id);
      const title = story?.title || route.story_id;
      const normalize = text => String(text || '').replace(/[\s，,！!·・]/g, '');
      const members = storyMembers.get(route.story_id) || new Set();
      const nativeNames=new Set(nativeCharacters().map(a=>a.canonical_name));
      const selections = [], missing = [];
      for (const actor of actors) {
        if (nativeNames.has(actor.canonical_name)) continue;
        const profiles = actor.chapter_entries.filter(f => normalize(f.chapter) === normalize(title));
        if (!profiles.length && ![actor.actor_id, actor.canonical_name, ...(actor.aliases || [])].some(n => members.has(n))) continue;
        const ast = state.actor_scene_states?.[actor.actor_id];
        const preferred = ast?.profile_entry_id ?? ast?.entry_id;
        const all = [...actor.forms, ...profiles];
        const form = profiles.find(f => String(f.entry_id) === String(preferred)) ||
          profiles[0] || all.find(f => String(f.entry_id) === String(preferred)) || actor.default_form || actor.forms[0];
        if (!form) { missing.push(actor.canonical_name); continue; }
        selections.push({ character_id: actor.actor_id, canonical_name: actor.canonical_name, form,
          onstage: !!state.actor_scene_states?.[actor.actor_id] });
      }
      const chat = host.chatId();
      return plugin.applyStoryCharacters(chat, selections, {
        story_id: route.story_id, title, scene_id: state.active_route.scene_id,
        missing_names: missing
      });
    },
    currentSave() {
      try { const {chat,store}=context(),ptr=host.readStoryMeta(chat);return {ok:true,key:host.identity().key,save:{currentChapter:store.story_context?.title||store.currentChapter||'',snapshots:(store.snapshots||[]).map(s=>({...s,label:s.reason}))},story:store.story_context||null,book:ptr.book,mode:ptr.lore_mode}; }
      catch(e){return {ok:false,reason:e.message};}
    },
    listPortraitForms() {
      try {
        const chat=host.chatId();
        if (host.readPortraitForms) return {ok:true,characters:host.readPortraitForms(chat)};
        return {ok:true,characters:plugin.portraitForms(plugin.loadSidecar(chat).characters)};
      } catch(e) { return {ok:false,reason:e.message,characters:[]}; }
    },
    listCharacters() {
      try { const chat=host.chatId(),store=host.readCatalogView?.(chat) || plugin.loadSidecar(chat);
        const routeId=storyState?.active_route?.route_id;
        const route=runtimeData?.routeById?.[routeId] || (runtimeData?.routes?.routes||[]).find(r=>r.route_id===routeId);
        const members=storyMembers.get(route?.story_id)||new Set();
        const records=Object.entries(store.characters||{}),byName=new Map(),protectedNames=new Map();
        for(const entry of records) {
          const name=entry[1].canonical_name,prior=byName.get(name);
          if(!prior || (!prior[1].memory_enabled && entry[1].memory_enabled))byName.set(name,entry);
          for(const key of [entry[1].name,...(entry[1].aliases||[])])if(key&&!protectedNames.has(key))protectedNames.set(key,entry[0]);
        }
        const list=currentCatalog().filter(a=>a.forms.length || a.chapter_entries.length ||
          store.characters[a.actor_id] || byName.has(a.canonical_name));
        const ids=new Set(list.map(a=>a.actor_id)),names=new Set(list.map(a=>a.canonical_name));
        for(const [id,rec] of records) {
          if(!ids.has(id)&&!names.has(rec.canonical_name)){
            list.push({actor_id:id,canonical_name:rec.canonical_name||id,aliases:rec.aliases||[],forms:[],chapter_entries:[],default_form:null});
            names.add(rec.canonical_name);
          }
        }
        return {ok:true,characters:list.map(a=>{
        const named=byName.get(a.canonical_name),exact=store.characters[a.actor_id];
        const [recordId,rec]=exact && (exact.memory_enabled || !named?.[1]?.memory_enabled)?[a.actor_id,exact]:(named||[]);
        const selected=rec?.forms?.[rec?.selection?.primary] || a.native_forms?.find(f=>f.enabled);
        const forms=[...a.forms,...a.chapter_entries];
        for(const f of Object.values(rec?.forms||{})) if(!forms.some(x=>x.form_id===f.form_id))forms.push(f);
        const enabled=!!selected&&rec?.enabled!==false;
        const primary=rec?.selection?.primary ?? selected?.form_id;
        const summary=rec?.memory_enabled?(rec.summary||plugin.memorySummary(rec)):null;
        const base=rec?.memory_base_form||forms.find(f=>String(f.entry_id)===String(selected?.entry_id));
        const row={
        name:a.canonical_name,character_id:a.actor_id,actor_id:a.actor_id,aliases:[...new Set([...(a.aliases||[]),...(rec?.aliases||[])])],
        current_form:enabled?(selected.label||selected.comment_pk):'',current_form_id:enabled?String(primary):null,default_form:a.default_form?.label||a.default_form?.comment_pk||'',
        influence:(rec?.protected??plugin.archiveProtection.isArchiveProtected(store,recordId||protectedNames.get(a.actor_id)))?'已有动态档案/独立条目':'普通',manual_locked:!!store.manual?.[a.canonical_name]||!!a.native_forms?.length,
        memory_enabled:!!rec?.memory_enabled,memory_id:summary?recordId:null,memory_count:summary?.count||0,
        base_form_id:base?String(base.form_id):null,base_form_label:base?.label||'',
        memory_last_message:summary?.last??-1,
        forms:forms.map(f=>({id:f.form_id,label:f.label})),
        entries:forms.map(f=>({id:f.form_id,label:f.label,kind:/[（(]剧情[·・]/.test(String(f.comment_pk||f.label||''))?'chapter':'form',enabled:enabled&&String(f.form_id)===String(primary)})),
        in_story:route ? members.has(a.actor_id)||members.has(a.canonical_name)||(store.story_context?.story_id===route.story_id&&(store.story_context.character_ids||[]).includes(a.actor_id)) : false,
        form_count:new Set(forms.map(f=>f.form_id)).size,pending:false};
        // Older card builds read these on confirmation. Avoid hashing, copying or serializing all histories on list render.
        let stamp,original;
        const source=()=>original??=(rec?.original?.()||rec);
        Object.defineProperties(row,{
          memory_stamp:{get:()=>summary?(stamp??=plugin.memoryStamp(source())):null},
          memory:{get:()=>source()?.dynamic?.[source()?.active_timeline||'main']||{}}
        });
        return row;})}; }
      catch(e){return {ok:false,reason:e.message};}
    },
    memoryDetails(id) {const chat=host.chatId();plugin.reconcileMemory(chat);return plugin.memoryDetails(chat,id);},
    async editMemory(id,change,stamp) {
      const chat=host.chatId();const result=plugin.editIndependent(chat,id,change,stamp);
      if(change.kind==='undo'||change.kind==='shorten')plugin.reconcileMemory(chat);
      await host.flush();if(host.chatId()!==chat)throw Error('聊天已切换，修改保存在原聊天');return result;
    },
    async replaceIndependentBase(name,formId,stamp) {
      const {chat,store}=context(),actor=find(name);
      if(!actor)throw Error('找不到该角色');
      const entry=Object.entries(store.characters||{}).find(([id,rec])=>rec.memory_enabled&&(id===actor.actor_id||rec.canonical_name===actor.canonical_name));
      if(!entry?.[1]?.memory_enabled)throw Error('该角色未建立独立记忆');
      const [id,rec]=entry;
      const form=[...actor.forms,...actor.chapter_entries].find(f=>String(f.form_id)===String(formId)&&String(f.form_id)!==String(rec.selection.primary));
      if(!form)throw Error('基础档案已不存在，请重新选择');
      const result=plugin.editIndependent(chat,id,{kind:'base-form',form},stamp);
      await host.flush();
      if(host.chatId()!==chat)throw Error('聊天已切换，修改已保存在原聊天');
      if(plugin.memoryDetails(chat,id).base_form?.form_id!==String(formId))throw Error('基础档案保存后回读不一致');
      return result;
    },
    async compressRange(id, keys) {
      const api=plugin.memoryCompressionApi||{backend:true};
      if(!api.backend&&(!api.url||!api.model||!api.key))throw Error('后台压缩配置尚未就绪');
      const chat=host.chatId();plugin.reconcileMemory(chat);
      const details=plugin.memoryDetails(chat,id);
      const wanted=Array.isArray(keys)?keys:[];
      const byKey=new Map(details.rows.map(row=>[row.key,row]));
      if(!wanted.length||wanted.some(key=>!byKey.has(key)))throw Error('请选择有效的记忆区间');
      const result=await plugin.compressIndependent({content:details.content,rows:wanted.map(key=>byKey.get(key))},api);
      if(host.chatId()!==chat||plugin.memoryDetails(chat,id).stamp!==details.stamp)throw Error('聊天或资料已变化，压缩结果已作废');
      return manager.editMemory(id,{kind:'compress-range',keys:wanted,groups:result.groups},details.stamp);
    },
    async previewCompression(id,api) {
      const chat=host.chatId();plugin.reconcileMemory(chat);
      const details=plugin.memoryDetails(chat,id);
      if(!details.rows.length)throw Error('暂无可压缩的独立记忆');
      if(!api?.backend&&(!api?.url||!api?.model||!api?.key))throw Error('后台压缩配置尚未就绪');
      const result=await plugin.compressIndependent(details,api);
      if(host.chatId()!==chat||plugin.memoryDetails(chat,id).stamp!==details.stamp)throw Error('聊天或资料已变化，压缩结果已作废');
      return {...result,stamp:details.stamp};
    },
    async enable() { const chat=host.chatId();await host.prepare(chat);plugin.enableCloneMode(chat);await host.flush();return manager.currentSave(); },
    async createIndependent(name, content, selectedFormId) {
      name=CharacterNames.displayName(String(name||'').trim());
      if(!name)throw Error('请填写角色姓名');
      const chat=host.chatId();
      if(!chat)throw Error('请先打开聊天');
      if(host.hasSnapshot)await manager.openCurrent(chat);
      else if(host.prepare)await host.prepare(chat);
      if(host.chatId()!==chat)throw Error('聊天已切换，请重试');
      if(runtimeData)manager.setData(runtimeData);
      if(host.readStoryMeta(chat).lore_mode!=='clone')await manager.enable();
      const actor=find(name),store=plugin.loadSidecar(chat);
      const existing=Object.entries(store.characters||{}).find(([,r])=>r.canonical_name===name);
      const id=existing?.[0]||actor?.actor_id||'manual_'+Array.from(name).map(c=>c.codePointAt(0).toString(16)).join('_');
      const rec=store.characters[id];
      const all=[...(actor?.forms||[]),...(actor?.chapter_entries||[]),...Object.values(rec?.forms||{})];
      const selected=selectedFormId==null?null:all.find(f=>String(f.form_id)===String(selectedFormId));
      if(selectedFormId!=null&&!selected)throw Error('选择的形态已不存在，请重新选择');
      const seed=selected||rec?.forms?.[rec?.selection?.primary]||actor?.native_forms?.find(f=>f.enabled)||actor?.default_form||all[0];
      const text=String(content||'').trim()||seed?.content;
      if(!text)throw Error('没有现成资料，请手动填写角色资料；不会自动编造');
      const result=plugin.createIndependentMemory(chat,{character_id:id,canonical_name:name,aliases:actor?.aliases||[name]},
        {...seed,content:text,keys:seed?.keys?.length?seed.keys:[name]},all);
      if(!result.ok)throw Error(result.reason||'建立独立记忆失败');
      await host.flush();
      if(host.chatId()!==chat)throw Error('聊天已切换；已建立在原聊天中');
      const ptr=host.readStoryMeta(chat);
      if(!(host.readBook(ptr.book)||[]).some(e=>e.character_id===id&&e.enabled!==false&&!e.disable))throw Error('独立条目回读失败');
      return {ok:true,character_id:id};
    },
    async selectForm(name,id) {
      const {chat,store}=context(),actor=find(name);if(!actor)throw Error('unknown_character');
      const current=store.characters[actor.actor_id]||Object.values(store.characters||{}).find(r=>r.canonical_name===actor.canonical_name);
      if(current?.memory_enabled) {
        if(String(id)===String(current.selection?.primary))return {ok:true,skipped:true};
        throw Error('该角色已使用独立记忆条目，原始形态已关闭');
      }
      if(host.readStoryMeta(chat).lore_mode!=='clone')await manager.enable();
      const form=[...actor.forms,...actor.chapter_entries].find(f=>f.form_id===String(id));if(!form)throw Error('unknown_form');
      plugin.snapshot(chat,'manual_form:'+name);
      const nativeForm=actor.native_forms?.some(f=>f.form_id===form.form_id);
      if (actor.native_forms?.length) {
        const pointer=host.readStoryMeta(chat);
        const nativeIds=new Set(actor.native_forms.map(f=>String(f.source_uid)));
        host.writeBook(pointer.book,host.readBook(pointer.book).filter(e=>!nativeIds.has(String(e.uid))));
        for(const original of actor.native_forms) plugin.upsertCharacterForm(chat,
          {character_id:actor.actor_id,canonical_name:actor.canonical_name,clone_uid:Number(actor.native_forms[0].source_uid)},
          {...original,independent:true});
      }
      plugin.upsertCharacterForm(chat,{character_id:actor.actor_id,canonical_name:actor.canonical_name,
        ...(nativeForm ? {clone_uid:Number(form.source_uid)} : {})},
        nativeForm ? {...form,independent:true} : form);
      plugin.switchForm(chat,actor.actor_id,{primary:form.form_id});
      const next=plugin.loadSidecar(chat);next.characters[actor.actor_id].enabled=true;next.manual||={};next.manual[name]={locked:true};plugin.recompileAndWrite(chat,next);
      await host.flush();return {ok:true};
    },
    async setManual(name,locked){const {chat,store}=context();store.manual||={};if(locked)store.manual[name]={locked:true};else delete store.manual[name];host.writeSidecar(chat,store);await host.flush();return {ok:true};},
    async snapshot(reason){const chat=host.chatId();const result=plugin.snapshot(chat,reason);await host.flush();return result;},
    async rollback(id){const chat=host.chatId();const result=plugin.rollback(chat,id);if(result.ok)await host.flush();return result;}
  };return manager;
}
const api={createManager,buildCatalog};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(typeof globalThis!=='undefined')globalThis.__ARK_CWB_MANAGER__=api;
