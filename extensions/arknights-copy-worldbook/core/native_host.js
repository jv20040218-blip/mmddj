'use strict';
// The synchronous core uses a hydrated cache; only flush() acknowledges a native save.
const Snapshot = require('./book_snapshot');
const SnapshotStore = require('./snapshot_store');
const Recall = require('./memory_recall');
const Keys = require('./keys');
const Protection = require('./archive_protection');
const PIN_UID = 2147482999, PIN_COMMENT = 'ARK::ChatLore::BookSnapshot::v1';
const META_UID = 2147483000;
const META_COMMENT = 'ARK::ChatLore::Sidecar::v2';
const clone = value => JSON.parse(JSON.stringify(value));
function createNativeHost(root, options) {
  const o = options || {}, books = new Map(), stores = new Map(), pointers = new Map();
  const dirty = new Map(), serializedBooks = new Map(); let tail = Promise.resolve(), hydrated = null, baseline = [], baselineName = '', revision = 0;
  const pins = new Map(), projected = new WeakSet();
  let referenceEntries, referenceLoad, selectedPin, selectedRows, catalogRevision = 0;
  let baselineByUid = new Map(), baselineByComment = new Map();
  function selectView(pin) {
    if (selectedRows && selectedPin === pin) return;
    const resolved = Snapshot.restore(referenceEntries, pin);
    selectedRows = {...resolved};
    for (const [uid, on] of Object.entries(pin?.switches || {}))
      if (selectedRows[uid]) selectedRows[uid] = {...selectedRows[uid],disable:!on};
    baseline = rows({entries:selectedRows});
    baselineByUid = new Map(); baselineByComment = new Map();
    for (const entry of baseline) {
      const uid = String(entry.uid), comment = entry.comment || entry.name;
      if (!baselineByUid.has(uid)) baselineByUid.set(uid,entry);
      if (!baselineByComment.has(comment)) baselineByComment.set(comment,entry);
    }
    selectedPin = pin;
    catalogRevision++;
  }
  const context = () => root.SillyTavern?.getContext?.() || {};
  function identity() {
    const c = context(), card = c.characters?.[c.characterId];
    const chat = c.getCurrentChatId?.() ?? c.chatId;
    const avatar = card?.avatar || '';
    return { chat: chat == null ? '' : String(chat), avatar, key: JSON.stringify([avatar, chat]), context: c, card };
  }
  function check(chat) {
    const id = identity();
    if (!id.chat || !id.avatar || String(chat) !== id.chat || hydrated !== id.key) throw Error('chat_scope_changed_or_not_ready');
    return id;
  }
  function capture(chat) { return { ...check(chat), context: undefined, card: undefined }; }
  function isCurrent(ticket) { return !!ticket && ticket.key === identity().key && hydrated === ticket.key; }
  function pointer(id) {
    const vars = id.context.chatMetadata?.variables || {};
    const b = vars.ark_story_v2 || {}, s = b.state || {};
    const bound = id.context.chatMetadata?.world_info;
    const saved = b.book || s.clone_book || b.clone_book || (/^ARK-ChatLore-/.test(bound || '') ? bound : null);
    return pointers.get(id.key) || { lore_mode: b.lore_mode || s.lore_mode || (saved && saved === bound ? 'clone' : 'baseline'), book: saved || null, sidecar_rev: b.sidecar_rev || s.sidecar_rev || 0 };
  }
  function metadata(id, ptr) {
    const md = id.context.chatMetadata;
    if (!md) throw Error('missing_chat_metadata');
    md.variables ||= {}; const b = md.variables.ark_story_v2 ||= {};
    Object.assign(b, { lore_mode: ptr.lore_mode, book: ptr.book, sidecar_rev: ptr.sidecar_rev });
    if (b.state) Object.assign(b.state, { lore_mode: ptr.lore_mode, clone_book: ptr.book, sidecar_rev: ptr.sidecar_rev });
  }
  async function post(endpoint, body) {
    const headers = context().getRequestHeaders?.();
    if (!headers) throw Error('missing_native_request_headers');
    const response = await root.fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store', arkWorldName:body.name, arkCompactSnapshot:true });
    if (!response.ok) throw Error('native_http_' + response.status);
    return response.json();
  }
  const io = o.io || {
    async digest(content) {
      if (!root.Worker) return require('./hash').sha256(content);
      const base = root.__ARK_CWB_BASE__ || '/scripts/extensions/third-party/arknights-copy-worldbook/';
      const url = new URL('hash.worker.js?v=1.0.16', new URL(base, root.location.href));
      return new Promise((resolve,reject) => {
        const worker = new root.Worker(url.href);
        worker.onmessage = e => {worker.terminate();resolve(e.data);};
        worker.onerror = () => {worker.terminate();reject(Error('快照校验线程无法启动，请刷新后重试'));};
        worker.postMessage(content);
      });
    },
    async read(name) { const staged=root.__ARK_TABLET_SYNC__?.readStaged(name); return staged || post('/api/worldinfo/get', { name }); },
    async write(name, data) {
      if (root.__ARK_TABLET_SYNC__ && await root.__ARK_TABLET_SYNC__.stageBook(name, data)) return;
      await post('/api/worldinfo/edit', { name, data });
      const wi = await import('/scripts/world-info.js');
      wi.worldInfoCache?.delete(name);
      if (!serializedBooks.has(name) && !name.startsWith(SnapshotStore.PREFIX)) await wi.updateWorldInfoList();
    },
    async live(name) { return post('/api/worldinfo/get', {name}); },
    async baseline() {
      const base = root.__ARK_STORY_EXTENSION__?.base || '/scripts/extensions/third-party/mmddj/';
      const r = await root.fetch(new URL('data/base_worldbook.' + Snapshot.reference.slice(0,12) + '.json', new URL(base, root.location.href)).href);
      if (!r.ok) throw Error('baseline_http_' + r.status); return r.json();
    },
    async saveChat() { const result = await context().saveChat?.(); if (result === false) throw Error('native_chat_save_rejected'); }
  };
  const snapshotStore = SnapshotStore.createStore(io);
  function rows(book) { return Object.values(book?.entries || {}).map(e => ({ ...e, name: e.comment || e.name, keys: e.key || e.keys || [], enabled: !e.disable })); }
  async function prepare(chat) {
    const id = identity(); if (String(chat) !== id.chat || !id.chat || !id.avatar) throw Error('no_current_chat');
    if (id.context.groupId != null || !o.io && !(id.card?.data?.extensions?.tavern_helper?.scripts || []).some(s => String(s.name||'').startsWith('ARK_UI'))) throw Error('unsupported_character');
    const key = id.key;
    if (!referenceEntries) {
      referenceLoad ||= io.baseline().then(raw => {
        if (!raw?.entries) throw Error('无法读取基础资料');
        referenceEntries = raw.entries;
      }).finally(() => { referenceLoad = null; });
      await referenceLoad;
    }
    if (identity().key !== key) throw Error('chat_changed_during_prepare');
    baselineName = id.card?.data?.extensions?.world || '';
    const ptr = pointer(id);
    if (ptr.book && !books.has(ptr.book)) {
      const raw = await io.read(ptr.book);
      if (identity().key !== key) throw Error('chat_changed_during_prepare');
      if (raw?.ark_chat_scope !== key) throw Error('clone_scope_mismatch');
      books.set(ptr.book, rows(raw).filter(e => e.comment !== META_COMMENT && e.comment !== PIN_COMMENT));
      const rec = Object.values(raw.entries || {}).find(e => e.comment === META_COMMENT);
      const pinned = raw.entries?.[PIN_UID];
      if (pinned?.comment === PIN_COMMENT) pins.set(key,await snapshotStore.load(JSON.parse(pinned.content)));
      if (pinned && pinned.comment !== PIN_COMMENT) throw Error('专属世界书保留编号冲突');
      if (rec) stores.set(key, JSON.parse(rec.content));
    }
    if (identity().key !== key) throw Error('chat_changed_during_prepare');
    selectView(pins.get(key));
    pointers.set(key, ptr); hydrated = key;
    return { ...ptr };
  }
  function schedule(chat) { const id = check(chat); dirty.set(id.key, { ...capture(chat), version: ++revision }); }
  function nativeBook(ticket, compactPin) {
    const ptr = pointers.get(ticket.key), entries = {};
    for (const e of books.get(ptr.book) || []) {
      const uid = Number(e.uid); if (!Number.isInteger(uid) || uid === META_UID || entries[uid]) throw Error('invalid_clone_uid');
      const src = baselineByUid.get(String(e.source_uid)) || baselineByComment.get(e.comment_pk) || {};
      entries[uid] = { order:100, position:0, depth:4, probability:100, useProbability:true, selective:true, selectiveLogic:0, ...src, ...e, uid, key: e.keys || e.key || [], keysecondary: e.keysecondary || [],
        disable: e.enabled === false || e.disable === true, constant: e.constant !== false, content: String(e.content || '') };
    }
    entries[META_UID] = { uid: META_UID, comment: META_COMMENT, key: [], keysecondary: [], disable: true, constant: false,
      content: JSON.stringify(stores.get(ticket.key) || {}), order: 0, position: 0 };
    if (pins.has(ticket.key)) {
      if (entries[PIN_UID]) throw Error('专属世界书保留编号冲突');
      entries[PIN_UID] = {uid:PIN_UID,comment:PIN_COMMENT,key:[],keysecondary:[],disable:true,constant:false,
        content:JSON.stringify(compactPin),order:0,position:0};
    }
    return { entries, ark_chat_scope: ticket.key, ark_schema: 2 };
  }
  async function flush() {
    const task = tail.catch(() => {}).then(async () => {
      const pending = [...dirty.values()].filter(t => t.key === identity().key);
      for (const ticket of pending) {
        if (!isCurrent(ticket)) throw Error('chat_changed_before_commit');
        const ptr = pointers.get(ticket.key);
        if (!ptr?.book || !/^ARK-ChatLore-/.test(ptr.book) || ptr.book === baselineName) throw Error('refusing_base_write');
        const pin = pins.get(ticket.key);
        const compactPin = !pin ? null : (o.io || root.__ARK_WORLD_REVISIONS__?.snapshotSupport) ? await snapshotStore.save(pin) : pin;
        if (pin !== pins.get(ticket.key)) throw Error('snapshot_changed_during_commit');
        if (!isCurrent(ticket)) throw Error('chat_changed_before_commit');
        const book = nativeBook(ticket, compactPin), serialized=JSON.stringify(book);
        if(serializedBooks.get(ptr.book)!==serialized){
          await io.write(ptr.book, book);
          const readback = await io.read(ptr.book);
          if (JSON.stringify(readback?.entries) !== JSON.stringify(book.entries) || readback.ark_chat_scope !== ticket.key) throw Error('native_readback_mismatch');
          serializedBooks.set(ptr.book,serialized);
        }
        if (!isCurrent(ticket)) throw Error('chat_changed_during_commit');
        const id = identity(); metadata(id, ptr);
        if (ptr.lore_mode === 'clone') id.context.chatMetadata.world_info = ptr.book;
        else if (id.context.chatMetadata.world_info === ptr.book) id.context.chatMetadata.world_info = null;
        await io.saveChat(); if (dirty.get(ticket.key)?.version === ticket.version) dirty.delete(ticket.key);
      }
    }); tail = task; return task;
  }
  const host = {
    now: () => Date.now(), chatId: () => identity().chat, identity, capture, isCurrent, prepare, flush,
    isReady(chat) { try { check(chat); return true; } catch (_) { return false; } },
    cloneName(chat) { const id = check(chat); let h = 2166136261; for (const c of id.key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return 'ARK-ChatLore-' + (h >>> 0).toString(16) + '-' + Date.now().toString(36); },
    listBooks: () => [...books.keys()], bookExists: name => books.has(name),
    createBook(name, entries) { if (!/^ARK-ChatLore-/.test(name) || name === baselineName) throw Error('refusing_base_write'); books.set(name, clone(entries || [])); schedule(identity().chat); },
    readBook(name) { return clone(books.get(name) || []); },
    readBookIndex(name) {
      return (books.get(name)||[]).map(({character_id,uid,memory_shadow,enabled,disable})=>
        ({character_id,uid,memory_shadow,enabled,disable}));
    },
    patchMemoryEntries(name, updates) {
      const id=check(identity().chat);
      if(pointer(id).book!==name)throw Error('not_current_clone');
      const entries=books.get(name);
      if(!entries)return false;
      const wanted=new Map(updates.map(entry=>[entry.character_id,entry]));
      const indexes=[];
      for(let i=0;i<entries.length;i++){
        const current=entries[i],next=wanted.get(current.character_id);
        if(!next||current.memory_shadow)continue;
        if(String(current.uid)!==String(next.uid))return false;
        indexes.push([i,next]);
      }
      if(indexes.length!==updates.length)return false;
      for(const [index,entry] of indexes)entries[index]=clone(entry);
      schedule(id.chat);
      return true;
    },
    readUnmanagedBook(name) { return clone((books.get(name) || []).filter(e => !e.character_id && !e.actor_id)); },
    readCompiledProfiles(name) {
      return (books.get(name)||[]).filter(e=>e.character_id&&!e.memory_shadow)
        .map(e=>({character_id:e.character_id,content:String(e.content||'')}));
    },
    readBaseContents(selectors) {
      if(!selectors.length)return [];
      return selectors.map(sel=>{
        const entry=baselineByUid.get(String(sel.entry_id??sel.source_uid)) ||
          baselineByComment.get(sel.comment_pk) || baseline.find(e=>Keys.exactEntryMatch(e,sel));
        return entry?.content?String(entry.content):'';
      });
    },
    writeBook(name, entries) { const id = check(identity().chat); if (pointer(id).book !== name) throw Error('not_current_clone'); books.set(name, clone(entries)); schedule(id.chat); },
    getChatLore(chat) { return check(chat).context.chatMetadata.world_info || null; },
    setChatLore(chat, name) { const id = check(chat); if (name != null && pointer(id).book !== name) throw Error('not_current_clone'); schedule(chat); },
    baseRevision: () => catalogRevision,
    releaseSnapshot() { return {reference:Snapshot.reference,overrides:{},removed:[]}; },
    hasSnapshot(chat) { return pins.has(check(chat).key); },
    async fetchSnapshot(chat) {
      const ticket = capture(chat), name = baselineName;
      if (!name) throw Error('这张角色卡尚未绑定主世界书');
      const live = io.live ? await io.live(name) : await io.baseline();
      if (!isCurrent(ticket) || name !== baselineName) throw Error('聊天或主世界书已切换');
      return Snapshot.snapshot(referenceEntries,live);
    },
    setSnapshot(chat,pin) {
      const id=check(chat);
      const next={...pin,switches:pin.switches || pins.get(id.key)?.switches || {}};
      selectView(next); pins.set(id.key,next); schedule(chat);
    },
    openingBook(name) {
      const id=identity(),pin=pins.get(id.key);
      if (!pin || !isCurrent(id) || name!==baselineName || pointer(id).lore_mode!=='clone') return null;
      const entries=()=>Object.values(selectedRows).map(e=>({uid:e.uid,name:e.comment,enabled:!e.disable,strategy:{keys:e.key||[]}}));
      return {read:async()=>entries(),write:async(_,update)=>{
        if(!isCurrent(id)||pins.get(id.key)!==pin)throw Error('存档已变化');
        const before=entries(), after=update(before),switches={...pin.switches};
        for(let i=0;i<before.length;i++)if(before[i].enabled!==after[i].enabled)switches[before[i].uid]=!!after[i].enabled;
        host.setSnapshot(id.chat,{...pin,switches}); await flush();
      }};
    },
    projectSnapshot(chat,lores) {
      const id=check(chat);
      if (!lores || projected.has(lores) || !pins.has(id.key) || pointer(id).lore_mode!=='clone') return;
      projected.add(lores);
      for(const list of [lores.chatLore,lores.globalLore])if(Array.isArray(list)){
        for(let i=list.length-1;i>=0;i--)if(list[i].world===pointer(id).book &&
          [META_COMMENT,PIN_COMMENT].includes(list[i].comment))list.splice(i,1);
      }
      const names=new Set(),uids=new Set();
      for (const rec of Object.values(stores.get(id.key)?.characters || {})) {
        if (!rec.memory_enabled) continue;
        names.add(rec.canonical_name);
        if(rec.canonical_name==='拉芙希妮')names.add('苇草');
        for (const form of rec.memory_replaced_forms || []) uids.add(String(form.entry_id));
      }
      Snapshot.project(lores,baselineName,selectedRows,names,uids);
    },
    getBaseBookName: () => baselineName, readBaseBook: () => clone(baseline),
    readStoryMeta(chat) { return { ...pointer(check(chat)) }; },
    writeStoryMeta(chat, ptr) { const id = check(chat); pointers.set(id.key, { ...pointer(id), ...ptr }); schedule(chat); },
    readSidecar(chat) { const id = check(chat); return stores.has(id.key) ? clone(stores.get(id.key)) : null; },
    readPortraitForms(chat) { return Recall.portraitForms(stores.get(check(chat).key)?.characters); },
    readCatalogView(chat) {
      const store=stores.get(check(chat).key)||{},characters={};
      for (const [id,rec] of Object.entries(store.characters||{})) {
        // store records are replaced on write. The accessor captures the list's original version,
        // so older cards still reject confirmations after an intervening edit.
        const forms=Object.fromEntries(Object.entries(rec.forms||{}).map(([key,f])=>[key,{
          form_id:f.form_id,entry_id:f.entry_id,comment_pk:f.comment_pk,label:f.label
        }]));
        characters[id]={canonical_name:rec.canonical_name,name:rec.name,aliases:[...(rec.aliases||[])],
          forms,selection:{...rec.selection},enabled:rec.enabled,memory_enabled:rec.memory_enabled,
          memory_base_form:rec.memory_base_form?{...rec.memory_base_form}:null,
          summary:rec.memory_enabled?Recall.memorySummary(rec):null,protected:Protection.protectionFor(rec).protected,
          original:()=>clone({...rec,memory_undo:undefined})};
      }
      return {characters,manual:clone(store.manual||{}),story_context:clone(store.story_context||{})};
    },
    readRoster(chat) {
      const store=stores.get(check(chat).key)||{};
      // Keep the old list's snapshot semantics, without cloning snapshots or the per-role undo archives.
      const characters=Object.fromEntries(Object.entries(store.characters||{}).map(([id,r])=>[id,{...r,memory_undo:undefined}]));
      return clone({characters,manual:store.manual,story_context:store.story_context});
    },
    readMemoryRecord(chat, id) {
      const record=stores.get(check(chat).key)?.characters?.[id];
      return record ? clone(record) : undefined;
    },
    writeSidecar(chat, data) { const id = check(chat); stores.set(id.key, clone(data)); schedule(chat); },
    readDesignApi() { return root.__ARK_CWB_TAVERN_API__.resolveGenerateApi({ context: context() }); }
  };
  return host;
}
const api = { createNativeHost, META_UID, META_COMMENT };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.__ARK_CWB_NATIVE_HOST__ = api;
