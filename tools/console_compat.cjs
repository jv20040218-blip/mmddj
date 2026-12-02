'use strict';

const CONSOLE_LAYOUT_CSS = `
#ark-ui-root.ark-console-fullscreen{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;max-height:none!important;min-height:0;transform:none!important;z-index:9999!important;overflow:hidden!important;box-sizing:border-box;grid-template-rows:auto minmax(0,1fr) auto;gap:0;background:var(--color-surface,#17232b);color:var(--color-on-surface,#e8f0f4)}
#ark-ui-root.ark-console-fullscreen>.ark-console-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left));min-height:48px;border-bottom:1px solid var(--color-outline-variant,#526873);box-sizing:border-box}
#ark-ui-root.ark-console-fullscreen .ark-console-heading{margin:0;font:600 16px/1.4 var(--font-body,system-ui);min-width:0;overflow-wrap:anywhere}
#ark-ui-root.ark-console-fullscreen>.ark-console-main{display:flex;flex-direction:column;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain}
#ark-ui-root.ark-console-fullscreen>.ark-console-main>div{flex:1 1 0%;min-height:0;min-width:0;width:100%;max-height:none}
#ark-ui-root.ark-console-fullscreen>.ark-console-footer{min-height:0;border-top:1px solid var(--color-outline-variant,#526873);padding-bottom:env(safe-area-inset-bottom);background:var(--color-surface,#17232b)}
#ark-ui-root.ark-console-fullscreen .ark-console-subnav{position:static;display:flex;justify-content:center;padding:4px 8px}
#ark-ui-root.ark-console-fullscreen .ark-console-footer>nav{position:static!important;width:100%;max-width:none}
#ark-ui-root .ark-play-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px 8px}
#ark-ui-root .ark-play-nav button,#ark-ui-root .ark-save-page button,#ark-ui-root .ark-home-link{min-height:44px;font:inherit;font-weight:600;color:inherit;padding:5px 12px;border-radius:6px}
#ark-ui-root .ark-play-nav button[aria-pressed=true]{background:var(--color-surface-container-high,#324751);border-bottom:3px solid var(--color-primary,#6ad5df)}
#ark-ui-root .ark-save-page{overflow:auto;padding:16px;min-height:0}
#ark-ui-root .ark-save-page details{padding:12px 4px;border-bottom:1px solid var(--color-outline-variant,#526873)}
#ark-ui-root .ark-save-page summary{cursor:pointer;padding:6px 0}
#ark-ui-root .ark-save-page details p{white-space:pre-wrap;overflow-wrap:anywhere}
#ark-ui-root .ark-save-page textarea,#ark-ui-root .ark-save-page input{box-sizing:border-box;width:100%;font:inherit;color:inherit;background:var(--color-surface-container,#20343f);border:1px solid var(--color-outline-variant,#697d87);padding:10px;border-radius:6px}
#ark-ui-root .ark-memory-editor{border:1px solid var(--color-outline-variant,#697d87);padding:12px;margin-top:12px}
#ark-ui-root .ark-save-heading{display:flex;align-items:center;justify-content:space-between}
#ark-ui-root.ark-console-fullscreen .ark-console-close{position:static!important;flex:0 0 auto;padding:7px 14px!important;min-height:40px;border:1px solid var(--color-outline-variant,#697d87)!important;background:var(--color-surface-container,#20343f)!important;color:inherit!important;cursor:pointer}
#ark-ui-root.ark-console-fullscreen button:focus-visible{outline:2px solid #62cdd2;outline-offset:-2px}
#ark-ui-root.ark-console-fullscreen{max-width:100%!important;margin:0!important;resize:none!important;touch-action:pan-x pan-y!important;overscroll-behavior:none!important}
#ark-ui-root.ark-console-fullscreen .ark-console-main{overflow:hidden!important;touch-action:pan-y}
#ark-ui-root.ark-console-fullscreen .ark-console-content *{resize:none}
#ark-ui-root.ark-console-fullscreen .ark-story-tab{max-width:100%;overflow-x:hidden;overscroll-behavior-y:contain;touch-action:pan-y}
`;

// A single bounded layout replaces both legacy FULL and MINI render branches.
// It does not depend on Tailwind grid/flex utility classes being available.
function createConsoleRenderer(v, ui, panes) {
  const h = v.createElementVNode, component = v.createVNode;
  const doc=window.parent?.document||document,scope=doc.defaultView||globalThis;
  const previous=scope.__ARK_CONSOLE_CONTROL__;
  if(previous&&typeof previous.dispose==='function')previous.dispose();
  let buttonGesture=null;
  const controller={
    isConnected:()=>!!ui.root.value?.isConnected,
    isOpen:()=>!!ui.visible.value,
    toggle(){
      if(!controller.isConnected()){
        globalThis.__ARK_CONSOLE_REMOUNT__?.();
        const current=scope.__ARK_CONSOLE_CONTROL__;
        return current&&current!==controller?current.toggle():false;
      }
      ui.visible.value=!ui.visible.value;
      return true;
    },
    dispose(){
      doc.removeEventListener('click',physicalButtonClick,true);
      doc.removeEventListener('pointerdown',rememberButtonGesture,true);
      doc.removeEventListener('pointercancel',cancelButtonGesture,true);
      scope.removeEventListener('resize',refit);
      scope.removeEventListener('orientationchange',refit);
      try{scope.visualViewport?.removeEventListener('resize',refit);}catch(_){}
      if(scope.__ARK_CONSOLE_CONTROL__===controller)delete scope.__ARK_CONSOLE_CONTROL__;
    }
  };
  // SillyTavern positions body with `position:fixed`, which leaves <html> at height 0;
  // <html> also carries a transform, so it is the containing block of fixed children.
  // Any percentage/`dvh` height on the console root therefore resolves to 0. Pin the
  // panel to the real viewport in pixels and keep the root a direct child of <body>.
  function viewportSize(){
    const d=ui.root.value?.ownerDocument||doc;
    const w=Math.round(scope.innerWidth||d.documentElement?.clientWidth||0);
    const ht=Math.round(scope.visualViewport?.height||scope.innerHeight||d.documentElement?.clientHeight||0);
    return {w,ht};
  }
  function fit(){
    const root=ui.root.value;if(!root)return false;
    const d=root.ownerDocument||doc,{w,ht}=viewportSize();
    if(!w||!ht)return false;
    try{if(root.parentElement!==d.body)d.body.appendChild(root);}catch(_){}
    const set=(property,value)=>root.style.setProperty(property,value,'important');
    set('position','fixed');set('top',(scope.visualViewport?.offsetTop||0)+'px');set('left','0');set('right','auto');set('bottom','auto');
    set('width',w+'px');set('height',ht+'px');
    set('max-width','none');set('max-height','none');set('transform','none');
    return true;
  }
  function refit(){if(ui.visible.value)fit();}
  function rememberButtonGesture(event){
    const button=event.target?.closest?.('.qr--button');
    buttonGesture=button&&button.textContent.trim()==='📖 控制台开关'
      ? {button,helperSequence:scope.__ARK_HELPER_TOGGLE_SEQ__||0}:null;
  }
  function cancelButtonGesture(){buttonGesture=null;}
  function physicalButtonClick(event){
    const button=event.target?.closest?.('.qr--button');
    if(!button||button.textContent.trim()!=='📖 控制台开关')return;
    const duplicate=buttonGesture?.button===button&&buttonGesture.helperSequence!==(scope.__ARK_HELPER_TOGGLE_SEQ__||0);
    buttonGesture=null;
    if(duplicate){event.preventDefault();event.stopImmediatePropagation();return;}
    try{
      if(controller.toggle()){
        event.preventDefault();event.stopImmediatePropagation();
      }
    }catch(e){console.error('[ARK_CONSOLE] direct button failed:',e);}
  }
  scope.__ARK_CONSOLE_CONTROL__=controller;
  doc.addEventListener('click',physicalButtonClick,true);
  doc.addEventListener('pointerdown',rememberButtonGesture,true);
  doc.addEventListener('pointercancel',cancelButtonGesture,true);
  scope.addEventListener('resize',refit);
  scope.addEventListener('orientationchange',refit);
  try{scope.visualViewport?.addEventListener('resize',refit);}catch(_){}
  v.onUnmounted(()=>controller.dispose());
  let locks = [];
  function unlock() {
    for (const [style, property, value, priority] of locks) {
      if (value) style.setProperty(property, value, priority);
      else style.removeProperty(property);
    }
    locks = [];
  }
  v.watch(ui.visible, visible => {
    unlock();
    if (!visible) return;
    const doc = ui.root.value?.ownerDocument || window.parent?.document || document;
    for (const node of [doc.documentElement, doc.body]) {
      for (const [property, value] of [['overflow', 'hidden'], ['overscroll-behavior', 'none']]) {
        locks.push([node.style, property, node.style.getPropertyValue(property), node.style.getPropertyPriority(property)]);
        node.style.setProperty(property, value, 'important');
      }
    }
    fit();
  }, { flush: 'post' });
  v.onMounted(()=>{if(ui.visible.value)fit();});
  v.onUnmounted(unlock);
  const archivePage = {
    setup() {
      const rows = v.shallowRef([]), message = v.ref('正在读取本存档…');
      let request = 0, unsubscribe, saveKey = null;
      const expanded = new Set();
      const editor=v.ref(null),busy=v.ref(false),notice=v.ref(''),preview=v.ref(null);
      const endpoint=v.ref(scope.localStorage?.getItem('ark-memory-compress-url')||'');
      const model=v.ref(scope.localStorage?.getItem('ark-memory-compress-model')||'');
      const activeCompression=(globalThis.__ARK_COPY_WORLDBOOK__||scope.__ARK_COPY_WORLDBOOK__)?.memoryCompressionApi;
      const secret=v.ref(activeCompression?.key||''); // Session memory only. Never serialize a key into chat/card/worldbook.
      const settingsOpen=v.ref(false),automatic=v.ref(!!activeCompression?.automatic);
      function manager(){return (globalThis.__ARK_COPY_WORLDBOOK__||scope.__ARK_COPY_WORLDBOOK__)?.manager;}
      function openEditor(row){
        try{editor.value={id:row.id,...manager().memoryDetails(row.id),draft:'',selected:null};preview.value=null;notice.value='';}
        catch(e){notice.value=e.message;}
      }
      async function changeMemory(change){
        if(busy.value||!editor.value)return;
        busy.value=true;const current=editor.value;
        try{const next=await manager().editMemory(current.id,change,current.stamp);
          if(editor.value===current){editor.value={id:current.id,...next,draft:'',selected:null};preview.value=null;notice.value='已保存并回读';}
          await refreshEntries();
        }catch(e){notice.value=e.message;}finally{busy.value=false;}
      }
      function configureCompression(){
        const url=new URL(endpoint.value);if(!/^https?:$/.test(url.protocol)||url.username||url.password)throw Error('请填写完整接口地址');
        if(!model.value.trim()||!secret.value.trim())throw Error('请填写模型ID和密钥');
        scope.localStorage.setItem('ark-memory-compress-url',url.href);
        scope.localStorage.setItem('ark-memory-compress-model',model.value.trim());
        const api={url:url.href,model:model.value.trim(),key:secret.value.trim(),automatic:automatic.value};
        const target=globalThis.__ARK_COPY_WORLDBOOK__||scope.__ARK_COPY_WORLDBOOK__;
        target.memoryCompressionApi=api;
        return api;
      }
      async function compress(){
        if(busy.value||!editor.value)return;
        busy.value=true;const current=editor.value;
        try{
          const result=await manager().previewCompression(current.id,configureCompression());
          if(editor.value===current)preview.value=result;
        }catch(e){notice.value=e.message;}finally{busy.value=false;}
      }
      async function refreshEntries() {
        const ticket = ++request;
        if (!ui.visible.value) return;
        rows.value = [];
        message.value = '正在读取本存档…';
        try {
          await (globalThis.__ARK_COPY_WORLDBOOK_READY__ || scope.__ARK_COPY_WORLDBOOK_READY__);
          const plugin = globalThis.__ARK_COPY_WORLDBOOK__ || scope.__ARK_COPY_WORLDBOOK__;
          const host = plugin?.host;
          if (!host) throw Error('专属条目扩展尚未就绪');
          const identity = host.identity();
          if(saveKey!==identity.key){saveKey=identity.key;expanded.clear();editor.value=null;preview.value=null;}
          if (!identity.chat) throw Error('请先打开聊天');
          const pointer = await host.prepare(identity.chat);
          if (ticket !== request || host.identity().key !== identity.key) return;
          const records = pointer.book ? plugin.loadSidecar(identity.chat).characters || {} : {};
          const entries = pointer.book ? host.readBook(pointer.book) || [] : [];
          rows.value = Object.entries(records).filter(([,rec]) =>
            rec.memory_enabled || plugin.archiveProtection.hasIndependentEntry(rec)).map(([id,rec]) => {
            const entry = entries.find(e => e.character_id === id && !e.memory_shadow) ||
              entries.find(e => rec.clone_uid != null && String(e.uid) === String(rec.clone_uid));
            return { id, name: rec.canonical_name || id, text: entry?.content || '当前副本中尚无正文。',
              enabled: !!entry && entry.enabled !== false && !entry.disable };
          });
          message.value = rows.value.length ? '' : '本存档还没有专属角色。可在「角色」中建立独立记忆。';
        } catch (error) {
          if (ticket === request) message.value = error.message;
        }
      }
      v.watch(ui.visible, open => { if (open) refreshEntries(); else request++; });
      v.onMounted(() => {
        unsubscribe = globalThis.__ARK_STORY_GET__?.()?.adapter.subscribe(event => { if (['reload','commit','worldbook_synced'].includes(event.reason)) refreshEntries(); });
        refreshEntries();
      });
      v.onUnmounted(() => { request++; unsubscribe?.(); });
      return () => h('section', {class:'ark-save-page'}, [
        h('div', {class:'ark-save-heading'}, [h('h3',null,'本存档的专属条目'), h('button',{type:'button',onClick:refreshEntries},'刷新')]),
        message.value ? h('p',{role:'status'},message.value) : null,
        h('button',{type:'button',onClick:()=>{settingsOpen.value=!settingsOpen.value;}},'压缩设置'),
        settingsOpen.value?h('div',{class:'ark-memory-settings'},[
          h('label',null,['轨迹流动完整接口地址',h('input',{value:endpoint.value,placeholder:'https://服务地址/v1/chat/completions',onInput:e=>{endpoint.value=e.target.value;}})]),
          h('label',null,['准确模型 ID（desk flash）',h('input',{value:model.value,onInput:e=>{model.value=e.target.value;}})]),
          h('label',null,['密钥（仅本次页面会话使用）',h('input',{type:'password',autocomplete:'off',value:secret.value,onInput:e=>{secret.value=e.target.value;}})]),
          h('label',null,[h('input',{type:'checkbox',checked:automatic.value,onChange:e=>{automatic.value=e.target.checked;}}),'回复保存后自动压缩（12条新增记忆或900字，自动应用）']),
          h('button',{onClick:()=>{try{configureCompression();notice.value='本次页面会话配置已生效';}catch(e){notice.value=e.message;}}},'启用本次会话配置')
        ]):null,
        notice.value?h('p',{role:'status'},notice.value):null,
        ...rows.value.map(r => h('details',{key:r.id,open:expanded.has(r.id),onToggle:e=>{if(e.target.open)expanded.add(r.id);else expanded.delete(r.id);}},[
          h('summary',null,r.name + (r.enabled ? '' : '（未启用）')),h('p',null,r.text),
          h('button',{type:'button',onClick:()=>openEditor(r)},'编辑资料与记忆')
        ])),
        editor.value?h('section',{class:'ark-memory-editor'},[
          h('h3',null,'专属资料与记忆'),
          h('label',null,['当前基础资料（保存后替换本存档条目正文）',h('textarea',{rows:12,value:editor.value.content,onInput:e=>{editor.value.content=e.target.value;}})]),
          h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'profile',content:editor.value.content})},'保存资料'),
          h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'lock',locked:!editor.value.profile_locked})},editor.value.profile_locked?'已锁定资料 · 点击允许剧情更新':'允许剧情更新 · 点击锁定资料'),
          h('h3',null,'逐条记忆'),
          ...editor.value.rows.map(r=>h('div',{key:r.key},[
            h('p',null,r.manual?'手工补记':'来源楼层 '+r.message_id+(r.source_hash?'':' · 旧记录，来源正文待核对')),
            h('textarea',{rows:3,value:r.sections?.['经历']||'',onInput:e=>{r.draft=e.target.value;}}),
            h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'edit',key:r.key,text:r.draft??r.sections?.['经历']??''})},'保存这条记忆'),
            h('button',{disabled:busy.value,onClick:()=>{editor.value.selected=r.key;editor.value.draft=r.sections?.['经历']||'';}},'编辑'),
            h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'delete',key:r.key})},'删除')
          ])),
          h('textarea',{rows:3,value:editor.value.draft,placeholder:'编辑选中记忆，或手工补记',onInput:e=>{editor.value.draft=e.target.value;}}),
          h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:editor.value.selected?'edit':'add',key:editor.value.selected,text:editor.value.draft})},editor.value.selected?'保存记忆':'新增手工记忆'),
          h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'undo'})},'撤销上次手工操作'),
          h('button',{disabled:busy.value,onClick:compress},busy.value?'处理中…':'压缩本角色'),
          preview.value?h('div',null,[h('h3',null,'压缩预览（应用前请检查事实）'),
            ...preview.value.groups.map(g=>h('p',null,'- '+g.text)),
            h('button',{disabled:busy.value,onClick:()=>changeMemory({kind:'compress',groups:preview.value.groups})},'应用压缩'),
            h('button',{onClick:()=>{preview.value=null;}},'取消压缩')]):null,
          h('button',{onClick:()=>{editor.value=null;preview.value=null;}},'关闭编辑')
        ]):null
      ]);
    }
  };
  return function renderConsole() {
    const tab = ({ dashboard: 'misc', settings: 'archive', worldbook: 'characters' })[ui.tab.value] || ui.tab.value;
    let content;
    if (tab === 'archive') content = component(archivePage);
    else if (tab === 'characters') content = component(panes.Lore, { onClosePanel: ui.closePanel });
    else if (tab === 'home') content = component(panes.Dashboard, { onNavigate: id => { ui.tab.value = id; } });
    else content = component(panes.Tools);
    const footer = [h('nav', {class:'ark-play-nav','aria-label':'控制台页面'},
      [['misc','剧情'],['characters','角色'],['archive','存档条目']].map(([id,label]) =>
        h('button',{type:'button','aria-pressed':String(tab===id),onClick:()=>{ui.tab.value=id;}},label)))];
    const root = h('div', {
      id: 'ark-ui-root', class: 'ark-console-fullscreen ark-global-statusbar-mount-point ' + (ui.theme.value?.theme === 'light' ? 'light-theme' : 'dark-theme'),
      role: 'dialog', 'aria-modal': 'true', 'aria-label': '方舟世界书控制台', ref: ui.root,
      style: { display: 'grid', position: 'fixed', inset: '0', width: '100vw', height: '100dvh', maxHeight: 'none', transform: 'none' }
    }, [
      h('header', { class: 'ark-console-toolbar' }, [h('h2', { class: 'ark-console-heading' }, '方舟控制台'), h('button', { type:'button', class:'ark-home-link', onClick:()=>{ui.tab.value='home';} }, '主页'), h('button', { type: 'button', class: 'ark-console-close', 'aria-label': '关闭控制台', onClick: ui.close }, '关闭 ×')]),
      h('main', { class: 'ark-console-main ark-console-content' }, [content]),
      h('footer', { class: 'ark-console-footer' }, footer)
    ]);
    v.nextTick(()=>{if(ui.visible.value)fit();});
    return v.withDirectives(root, [[v.vShow, ui.visible.value]]);
  };
}

// Bridge the original compiled console without editing its source maps or worldbook bodies.
// Resolve on every action: the helper may start before the character's binding is available.
function createConsoleBook(api, expectedName) {
  return {
    async resolve() {
      try {
        const books = await api.books();
        if (books && books.primary) return books.primary;
        if (books && books.additional && books.additional.length) return books.additional[0];
      } catch (_) {}
      // Only this card may use its bundled book as a fallback. Check that it really exists.
      let name = '';
      try { name = await api.characterName(); } catch (_) {}
      if (!String(name || '').includes('明日方舟')) return null;
      try {
        const book = await api.readBook(expectedName);
        if (Array.isArray(book) && book.length) return expectedName;
      } catch (_) {}
      return null;
    }
  };
}

function createScenarioSwitch(api, groups) {
  return {
    async apply(book, scenario, normalize) {
      const story = api.story();
      if (story?.adapter.getState().active_route) {
        story.adapter.cancelPending();
        const exited = await story.adapter.exitRoute(null);
        if (!exited.ok) throw Error('退出原剧情失败：' + (exited.detail || exited.error));
        const restored = await story.adapter.flushWorldbook();
        if (restored && !restored.ok) throw Error('恢复开局世界书失败：' + restored.error);
      }
      let changes = [], desired;
      await api.write(book, entries => {
        const signature = text => {
          const value = normalize(text).replace(/^\[联动角色\]/, '[角色]');
          const bracket = value.indexOf('('), name = (bracket < 0 ? value : value.slice(0, bracket)).trim();
          const state = bracket >= 0 && name.startsWith('[角色]') ? value.slice(bracket + 1).split(/[,)]/)[0].trim() : '';
          return name + (state && !state.startsWith('与') ? '(' + state : '');
        };
        const resolve = ref => {
          let found = entries.filter(e => normalize(e.name) === normalize(ref));
          if (!found.length) found = entries.filter(e => signature(e.name) === signature(ref));
          if (!found.length) found = entries.filter(e => (e.strategy?.keys || []).some(key => typeof key === 'string' && normalize(key) === normalize(ref)));
          if (found.length !== 1) throw Error('开局条目' + (found.length ? '匹配不唯一：' : '未找到：') + ref);
          return found[0].uid;
        };
        const enable = new Set(scenario.linkedWorldInfo.map(resolve));
        const disable = new Set((scenario.disabledWorldInfo || []).map(resolve));
        for (const uid of disable) enable.delete(uid);
        for (const group of groups) if (group.some(uid => enable.has(uid))) {
          for (const uid of group) if (!enable.has(uid)) disable.add(uid);
        }
        desired = new Map([...disable].map(uid => [uid, false]));
        for (const uid of enable) desired.set(uid, true);
        const present = new Set(entries.map(e => e.uid));
        for (const uid of desired.keys()) if (!present.has(uid)) throw Error('开局形态条目缺失 UID ' + uid);
        changes = [];
        return entries.map(entry => {
          const enabled = desired.has(entry.uid) ? desired.get(entry.uid) : !!entry.enabled;
          if (enabled !== !!entry.enabled) changes.push({ uid: entry.uid, comment: entry.name, from: !!entry.enabled, to: enabled });
          return { ...entry, enabled };
        });
      });
      if (!desired) throw Error('开局世界书更新未执行');
      const actual = new Map((await api.read(book)).map(e => [e.uid, !!e.enabled]));
      for (const [uid, enabled] of desired) if (actual.get(uid) !== enabled) throw Error('开局世界书回读不一致 UID ' + uid);
      return changes;
    }
  };
}

function patchConsole(source, expectedName, groups) {
  let result = source;
  function replaceOnce(from, to) {
    if (result.split(from).length !== 2) throw new Error('Console patch anchor is not unique: ' + from.slice(0, 100));
    result = result.replace(from, to);
  }
  const scenarioStart = result.indexOf('async applyScenario(e,t,o=!1){');
  const scenarioEnd = result.indexOf('},607(e,t,o)', scenarioStart);
  if (scenarioStart < 0 || scenarioEnd < scenarioStart) throw Error('Opening service anchors changed');
  const scenarioMethod = result.slice(scenarioStart, scenarioEnd);
  replaceOnce(scenarioMethod, scenarioMethod.replace(/let t=\[\];if\(await updateWorldbookWith[\s\S]*?(?=document\.dispatchEvent)/,
    'const t=await __ARK_CONSOLE_SCENARIOS__.apply(e,r,n);if('));
  replaceOnce('var t={261(',
    'const __ARK_CONSOLE_SCENARIOS__=(' + createScenarioSwitch.toString() + ')({read:name=>getWorldbook(name),write:(name,update)=>updateWorldbookWith(name,update),story:()=>typeof globalThis.__ARK_STORY_GET__===\'function\'?globalThis.__ARK_STORY_GET__():null},' + JSON.stringify(groups) + ');' +
    'const __ARK_CONSOLE_BOOK__=(' + createConsoleBook.toString() + ')({' +
    "books:()=>getCharWorldbookNames('current')," +
    "characterName:()=>typeof getCurrentCharacterName==='function'?getCurrentCharacterName():''," +
    'readBook:name=>getWorldbook(name)},' + JSON.stringify(expectedName) + ');' +
    "{const s=document.createElement('style');s.id='ark-console-fullscreen-css';s.textContent=" + JSON.stringify(CONSOLE_LAYOUT_CSS) + ';document.head.appendChild(s);}const __ARK_CONSOLE_RENDER__=(' + createConsoleRenderer.toString() + ');var t={261(');

  // The legacy MINI/drag shell must never become the entry or closing state.
  replaceOnce('k=(0,n.ref)(!0),w=(0,n.ref)(c.MINI)', 'k=(0,n.ref)(!1),w=(0,n.ref)(c.FULL)');
  replaceOnce("N=(0,n.ref)('worldbook'),S=(0,n.ref)('interceptor')", "N=(0,n.ref)('misc'),S=(0,n.ref)('lore')");
  replaceOnce('C.value=!1,t.value=c.MINI,V()', 'C.value=!1,t.value=c.FULL,V()');
  replaceOnce('se=()=>{w.value===c.FULL?w.value=c.MINI:w.value===c.MINI&&(w.value=c.FULL),setTimeout(()=>H(),350)}',
    'se=()=>{k.value=!1,w.value=c.FULL}');
  replaceOnce('U=()=>{w.value=c.MINI,setTimeout(()=>H(),350)}', 'U=()=>{k.value=!1,w.value=c.FULL}');
  replaceOnce('pe=()=>{const e=!(T.value?.isSystemEnabled??1);C.i.updateConfig({isSystemEnabled:e}),e&&H()}',
    'pe=()=>{var pw=window.parent||window;pw.__ARK_HELPER_TOGGLE_SEQ__=(pw.__ARK_HELPER_TOGGLE_SEQ__||0)+1;k.value=!k.value,w.value=c.FULL}');
  replaceOnce("document.addEventListener('ark:system-toggle',pe);const t=", "Array.from(new Set([document,window.parent?.document||document])).forEach(d=>d.addEventListener('ark:system-toggle',pe));const __arkClose=e=>{if(e.key==='Escape')k.value=!1};(window.parent?.document||document).addEventListener('keydown',__arkClose);const t=");
  replaceOnce("document.removeEventListener('ark:system-toggle',pe),t.removeEventListener", "Array.from(new Set([document,window.parent?.document||document])).forEach(d=>d.removeEventListener('ark:system-toggle',pe)),(window.parent?.document||document).removeEventListener('keydown',__arkClose),t.removeEventListener");
  const componentStart = result.indexOf("__name:'GlobalStatusBar'");
  const renderStart = result.indexOf('}),(e,t)=>', componentStart) + 3;
  const renderEnd = result.indexOf('}});r(748);const tl=', renderStart);
  if (componentStart < 0 || renderStart < componentStart || renderEnd < renderStart) throw Error('Global console renderer anchors changed');
  result = result.slice(0, renderStart) + '__ARK_CONSOLE_RENDER__(n,{visible:k,theme:T,tab:N,subTab:S,root:W,close:se,closePanel:()=>{E.value=null},subTabs:D},{Dashboard:je,Interceptor:ar,Lore:Hn,History:io,Settings:$r,Tools:Qr,BottomNav:f,SubNav:V})' + result.slice(renderEnd);

  replaceOnce("const e=await getCharWorldbookNames('current');e.primary?this.targetWorldbook=e.primary:e.additional&&e.additional.length>0&&(this.targetWorldbook=e.additional[0])",
    'this.targetWorldbook=await __ARK_CONSOLE_BOOK__.resolve()');
  replaceOnce("const e=await getCharWorldbookNames('current');return e&&e.primary?this.targetWorldbook=e.primary:e&&e.additional&&e.additional.length>0&&(this.targetWorldbook=e.additional[0]),this.targetWorldbook",
    'return this.targetWorldbook=await __ARK_CONSOLE_BOOK__.resolve()');
  replaceOnce("const e=await getCharWorldbookNames('current');p.value=e.primary||(e.additional&&e.additional.length>0?e.additional[0]:null)",
    'p.value=await __ARK_CONSOLE_BOOK__.resolve()');
  replaceOnce("catch(e){console.error('Failed to load primary worldbook',e)}",
    "catch(e){p.value=null;console.error('Failed to load primary worldbook',e)}");
  replaceOnce("const t=e.detail;t&&t.isSystemEnabled&&(await v(),await f())",
    'const t=e.detail||(0,C.useArkConfig)().value;t&&t.isSystemEnabled&&(await v(),await f())');
  replaceOnce('tavern_events.WORLDINFO_ENTRIES_LOADED,async()=>{for(const e of u.value)',
    'tavern_events.WORLDINFO_ENTRIES_LOADED,async()=>{await v();for(const e of u.value)');

  const oldEvent = "new CustomEvent('ark-config-updated')";
  if (result.split(oldEvent).length !== 3) throw new Error('Expected two config event emitters');
  result = result.split(oldEvent).join("new CustomEvent('ark-config-updated',{detail:{...(0,r.unref)(this.state)}})");

  // Never silently succeed and change the opening swipe when no book was updated.
  replaceOnce('async applyScenario(e,t=!1){const o=this.getTargetWorldbook();o&&await i.Gl.applyScenario(o,e,t)}',
    "async applyScenario(e,t=!1){const o=await __ARK_CONSOLE_BOOK__.resolve();if(!o)throw new Error('当前角色卡的主世界书尚未就绪，请等待角色加载后重试。');await i.Gl.applyScenario(o,e,t)}");
  replaceOnce('async getStatus(){const e=this.getTargetWorldbook();return e?await i.Gl.getWorldbookStatus(e):\'modified\'}',
    'async getStatus(){const e=await __ARK_CONSOLE_BOOK__.resolve();return e?await i.Gl.getWorldbookStatus(e):\'modified\'}');
  replaceOnce('async resetToBaseline(e){const t=e||this.getTargetWorldbook();t&&await i.Gl.resetToBaseline(t)}',
    'async resetToBaseline(e){const t=e||await __ARK_CONSOLE_BOOK__.resolve();if(!t)throw new Error(\'当前角色卡的主世界书尚未就绪。\');await i.Gl.resetToBaseline(t)}');
  replaceOnce('async closeSingleCharEntries(){const e=this.getTargetWorldbook();e&&await i.Gl.closeSingleCharEntries(e)}',
    'async closeSingleCharEntries(){const e=await __ARK_CONSOLE_BOOK__.resolve();if(!e)throw new Error(\'当前角色卡的主世界书尚未就绪。\');await i.Gl.closeSingleCharEntries(e)}');
  replaceOnce("async resetToBaseline(e){console.info('[ARK_EntryService] Resetting Worldbook to Baseline...');try{",
    "async resetToBaseline(e){console.info('[ARK_EntryService] Resetting Worldbook to Baseline...');try{if(typeof globalThis.__ARK_STORY_RESET_WORLD__==='function'){await globalThis.__ARK_STORY_RESET_WORLD__(e);document.dispatchEvent(new CustomEvent('ark:worldbook-data-changed',{detail:{worldbookName:e}}));toastr.success('全部世界书条目已重置，剧情进度已保留');return;}");
  replaceOnce("catch(e){console.error('[ARK_EntryService] Reset failed:',e),toastr.error('世界书重置失败: '+e.message)}",
    "catch(e){throw console.error('[ARK_EntryService] Reset failed:',e),toastr.error('世界书重置失败: '+e.message),e}");

  function replaceSection(start, end, replacement) {
    const from = result.indexOf(start), to = result.indexOf(end, from + start.length);
    if (from < 0 || to < from || result.split(start).length !== 2 || result.split(end).length !== 2) throw Error('Console section anchors changed: ' + start);
    replaceOnce(result.slice(from, to), replacement);
  }
  replaceSection("(0,n.createCommentVNode)(' 界面布局 (UI_LAYOUT) ')", "(0,n.createCommentVNode)(' 视觉表现 (APPEARANCE) ')",
    "(0,n.createElementVNode)('p',{class:'ark-console-layout-note'},'自适应全屏；正文黑体 16px，常规字重；标题按层级放大。'),");
  replaceSection('const d=(0,n.ref)(l.value?.uiWidth??400)', 'y=(0,n.computed)({get:()=>l.value?.theme', 'const ');
  replaceSection("(0,n.createCommentVNode)(' 拦截器开关 ')", "(0,n.createCommentVNode)(' 常驻条目显示 ')",
    "(0,n.createElementVNode)('p',null,'发送与回车使用酒馆原生行为；需要检查条目时请使用世界书中的手动检测。'),");
  replaceSection('v=(0,n.computed)({get:()=>l.value?.isInterceptorEnabled', 'B=(0,n.computed)({get:()=>l.value?.showConstantEntries', '');
  replaceSection("(0,n.createCommentVNode)(' PRE-CHECK ENABLED Toggle ')", "(0,n.createCommentVNode)(' MANUAL SCAN Button ')",
    "(0,n.createElementVNode)('span',null,'原生发送 · 不拦截'),");
  replaceOnce(' 拦截预警控制中心 ', ' 世界书手动检测 ');
  replaceOnce(' 监测所有世界书数据注入请求，以防止危险的内容污染与冗余的数据注入，优化上下文与LLM表现。 ', ' 手动查看当前可能触发的世界书条目，不拦截发送，不调用模型。 ');
  replaceOnce(' 开启后，无论是在被动发送拦截还是主动检测中，都将展示被激活的常驻条目（仅供检查调试）。 ', ' 手动检测时展示被激活的常驻条目，仅供检查调试。 ');
  replaceOnce(' 预检拦截时，同时估算即将发送的 Token。 ', ' 手动检测时估算上下文 Token。 ');
  replaceOnce('如果遇到拦截严重卡顿，请关闭此项。', '估算不调用模型；检测卡顿时可关闭此项。');
  return result;
}

// ---------------------------------------------------------------------------
// P0: opening-switch lifecycle
//
// The card mounts its startup page / return button inside the first message's
// .mes_text. SillyTavern rebuilds that subtree on every reloadCurrentChat(), so the
// previous Vue app keeps running against a detached node: the app is never
// unmounted, its Pinia store, watchers and 2049-entry status stay alive, and the
// next mount creates yet another app. Each opening switch leaked 1-2 apps; the
// tablet then spends its main thread on dead trees and the console stops reacting
// while native scrolling still works.
//
// This patch (a) always unmounts the previous app instead of trusting the DOM,
// (b) keeps the first message's HTML instead of wiping it, (c) drops the stale
// `hasMount` term that made every mount dispatch twice, (d) serialises opening
// switches so a double tap cannot write/save/reload in parallel and reports the
// stage that failed, and (e) adds a remount hook so a crashed console can be
// rebuilt from the toggle instead of requiring a page refresh.
const CONSOLE_HEALTH_SNIPPET = `
(function(){
  var si='ark-global-statusbar-mount-point';
  function hostDocument(){
    var hook=globalThis.__ARK_CONSOLE_MOUNT_POINT__;
    if(hook&&hook.isConnected) return hook.ownerDocument;
    try{ return window.parent.document||document; }catch(_){ return document; }
  }
  function hostWindow(){
    try{ return hostDocument().defaultView||window.parent||window; }catch(_){ return window; }
  }
  function root(){ return hostDocument().querySelector('#ark-ui-root'); }
  function healthy(){ var r=root(); return !!(r&&r.isConnected); }
  function remount(){
    if(typeof globalThis.__ARK_CONSOLE_REMOUNT__!=='function') return false;
    try{ return globalThis.__ARK_CONSOLE_REMOUNT__()===true; }catch(_){ return false; }
  }
  function ensure(){
    if(healthy()) return true;
    if(!remount()) return false;
    return healthy();
  }
  function isOpen(){
    var r=root();if(!r)return false;
    try{ return hostWindow().getComputedStyle(r).display!=='none'; }catch(_){ return false; }
  }
  // <html> has height 0 while <body> is fixed, and the panel root resolves
  // height:100% against it. Pin the root to the live viewport in pixels.
  function fit(){
    var r=root();if(!r)return false;
    var w=hostWindow(), d=r.ownerDocument||document;
    var vw=Math.round(w.innerWidth||d.documentElement.clientWidth||0);
    var vh=Math.round(w.innerHeight||d.documentElement.clientHeight||0);
    if(!vw||!vh)return false;
    try{ if(r.parentElement!==d.body) d.body.appendChild(r); }catch(_){}
    var s=r.style;
    s.setProperty('position','fixed','important');s.setProperty('top','0','important');s.setProperty('left','0','important');
    s.setProperty('right','auto','important');s.setProperty('bottom','auto','important');
    s.setProperty('width',vw+'px','important');s.setProperty('height',vh+'px','important');
    s.setProperty('max-width','none','important');s.setProperty('max-height','none','important');
    s.setProperty('transform','none','important');
    return true;
  }
  function ensureFit(){
    if(!isOpen()) return false;
    var r=root();if(!r) return false;
    var vh=Math.round(hostWindow().innerHeight||0);
    if(r.getBoundingClientRect().height<Math.max(160,Math.round(vh*0.5))) return fit();
    return true;
  }
  // SillyTavern can rewrite .mes_text in place (message edit / updateMessageBlock). That
  // removes the startup or return node without any reload and without changing the swipe
  // id, so the mount loop's dedupe cannot see it. Put the page back instead of leaving an
  // empty first message.
  function isArknights(){
    try{ return typeof getCurrentCharacterName==='function' && String(getCurrentCharacterName()).indexOf('明日方舟')>=0; }catch(_){ return false; }
  }
  function repairMount(){
    try{
      if(typeof SillyTavern==='undefined'||!SillyTavern.chat||!SillyTavern.chat[0]) return;
      if(!isArknights()) return;
      var mes=hostDocument().querySelector('#chat > .mes[mesid="0"] .mes_text');
      if(!mes) return;
      if(mes.querySelector('.ark-startup-mount-point, .ark-return-btn-mount-point')) return;
      var i=SillyTavern.chat[0].swipe_id||0;
      document.dispatchEvent(new CustomEvent(0===i?'ark:chat-mount-startup':'ark:chat-mount-return',{detail:{containerEl:mes}}));
    }catch(_){}
  }
  globalThis.__ARK_CONSOLE_HEALTH__=function(){
    var r=root();
    var d=hostDocument();
    return {roots:d.querySelectorAll('#ark-ui-root').length,connected:!!(r&&r.isConnected),
      vueErrors:globalThis.__ARK_CONSOLE_VUE_ERRORS__||0,mountPoints:d.querySelectorAll('.'+si).length};
  };
  // Rebuild during the capture phase: the freshly mounted component registers its own
  // bubble listener on document in time for the same event, so one tap opens it.
  function recoverOnToggle(){
    if(healthy()){ensureFit();return;}
    ensure();ensureFit();
  }
  var toggleDocs=[document];
  try{if(window.parent.document!==document)toggleDocs.push(window.parent.document);}catch(_){}
  toggleDocs.forEach(function(doc){doc.addEventListener('ark:system-toggle',recoverOnToggle,true);});
  setInterval(function(){ ensure(); ensureFit(); repairMount(); },2000);
})();
`;

function patchConsoleLifecycle(source) {
  let result = source;
  function replaceOnce(from, to) {
    const parts = result.split(from);
    if (parts.length !== 2) throw new Error('P0 anchor is not unique: ' + from.slice(0, 90));
    result = parts.join(to);
  }

  // (c) One dispatch per (container, swipe, identity); hasMount changed *after* the
  // dispatch, so keeping it in the comparison forced a redundant remount every time.
  replaceOnce(
    'e.containerEl===t.containerEl&&e.swipeId===t.swipeId&&e.isArknights===t.isArknights&&e.hasMount===t.hasMount)return;',
    'e.containerEl===t.containerEl&&e.swipeId===t.swipeId&&e.isArknights===t.isArknights)return;'
  );

  // (a0) Both handlers tear down whichever app is alive before mounting. The previous
  // code only unmounted when the *other* branch's node still existed, which is never
  // true after reloadCurrentChat() rebuilds .mes_text.
  replaceOnce('bi=e=>{const t=e.detail.containerEl', 'bi=e=>{try{di&&di.unmount()}catch(_){}di=null;try{pi&&pi.unmount()}catch(_){}pi=null;const t=e.detail.containerEl');
  replaceOnce('gi=e=>{const t=e.detail.containerEl', 'gi=e=>{try{pi&&pi.unmount()}catch(_){}pi=null;try{di&&di.unmount()}catch(_){}di=null;const t=e.detail.containerEl');

  // (a)+(b) Startup branch: unmount whatever was mounted before, keep the message HTML.
  replaceOnce(
    "{console.info('[ARK_STATUSBAR] Mounting Startup Navigator...'),t.innerHTML=''",
    "{console.info('[ARK_STATUSBAR] Mounting Startup Navigator...');" +
    "try{di&&di.unmount()}catch(_){}di=null;try{pi&&pi.unmount()}catch(_){}pi=null;" +
    "t.__arkMsgStash='undefined'==typeof t.__arkMsgStash?t.innerHTML:t.__arkMsgStash;t.innerHTML=''"
  );

  // (a)+(b) Return branch: unmount the startup app even when its node is already gone,
  // and put the message text back when a skipped reload left the container empty.
  replaceOnce(
    "{console.info('[ARK_STATUSBAR] Mounting Return Button...');const e=document.createElement('div');e.className=_l,t.appendChild(e),pi=(0,n.createApp)(rl),pi.use(Ai),pi.mount(e)}",
    "{console.info('[ARK_STATUSBAR] Mounting Return Button...');" +
    "try{pi&&pi.unmount()}catch(_){}pi=null;try{di&&di.unmount()}catch(_){}di=null;" +
    "if(t.__arkMsgStash!==undefined){try{if(!String(t.textContent||'').trim()&&t.__arkMsgStash!==t.innerHTML)t.innerHTML=t.__arkMsgStash}catch(_){}delete t.__arkMsgStash}" +
    "const e=document.createElement('div');e.className=_l,t.appendChild(e),pi=(0,n.createApp)(rl),pi.use(Ai),pi.mount(e)}"
  );

  // (a) unmount-all must not depend on the mount nodes still existing.
  replaceOnce(
    "document.addEventListener('ark:chat-unmount-all',Ci)",
    "document.addEventListener('ark:chat-unmount-all',function(e){" +
    "try{Ci(e)}catch(_){}" +
    "try{di&&di.unmount()}catch(_){}di=null;try{pi&&pi.unmount()}catch(_){}pi=null;" +
    "const t=e&&e.detail&&e.detail.containerEl;" +
    "if(t&&t.__arkMsgStash!==undefined){try{if(!String(t.textContent||'').trim()&&t.__arkMsgStash!==t.innerHTML)t.innerHTML=t.__arkMsgStash}catch(_){}delete t.__arkMsgStash}})"
  );

  // (e) Remount hook + Vue error recovery for the global console app.
  // The mount IIFE only creates the app; a second IIFE (same closure) owns the
  // remount/error-recovery helpers so a crashed or detached console can be rebuilt
  // without refreshing the page.
  replaceOnce(
    'mi=(0,n.createApp)(tl),mi.use(Ai),mi.mount(t)}(),Tl||',
    'mi=(0,n.createApp)(tl),mi.use(Ai),mi.mount(t),globalThis.__ARK_CONSOLE_MOUNT_POINT__=t}(),function(){' +
    'var __arkErr=function(err,inst,info){' +
    'globalThis.__ARK_CONSOLE_VUE_ERRORS__=(globalThis.__ARK_CONSOLE_VUE_ERRORS__||0)+1;' +
    'console.error("[ARK_CONSOLE] render error",info,err);' +
    'clearTimeout(globalThis.__ARK_CONSOLE_RECOVER_T__);' +
    'globalThis.__ARK_CONSOLE_RECOVER_T__=setTimeout(function(){try{globalThis.__ARK_CONSOLE_REMOUNT__()}catch(_){}},60)};' +
    'globalThis.__ARK_CONSOLE_REMOUNT__=function(){' +
    'try{mi&&mi.unmount()}catch(_){}mi=null;' +
    'var d=window.parent&&window.parent.document?window.parent.document:document;' +
    'var hook=globalThis.__ARK_CONSOLE_MOUNT_POINT__;' +
    'if(!hook||!hook.isConnected){' +
    'hook=d.querySelector("."+si);' +
    'if(!hook||!hook.isConnected){hook=d.createElement("div");hook.className=si;d.body.appendChild(hook)}' +
    'globalThis.__ARK_CONSOLE_MOUNT_POINT__=hook}' +
    'try{hook.innerHTML=""}catch(_){}' +
    'try{mi=(0,n.createApp)(tl);mi.use(Ai);mi.mount(hook)}catch(err){mi=null;console.error("[ARK_CONSOLE] remount failed",err);return false}' +
    'try{mi.config.errorHandler=__arkErr}catch(_){}' +
    'return true};' +
    'try{mi.config.errorHandler=__arkErr}catch(_){}' +
    '}(),Tl||'
  );

  // (d) Serialise the whole switch chain (apply -> save -> reload). A second tap used
  // to start a parallel worldbook write and a second reload; now it is rejected with a
  // visible message, and the flag is always released.
  replaceOnce(
    'onClick:t=>(async e=>{try{try{await s.StatusBarManager.getInstance().worldbook.applyScenario(e.swipeId)}',
    'onClick:t=>(async e=>{if(globalThis.__ARK_SCENARIO_SWITCH_BUSY__){if("undefined"!=typeof toastr)toastr.warning("正在切换开局，请等待当前切换完成");return}globalThis.__ARK_SCENARIO_SWITCH_BUSY__=!0;try{try{await s.StatusBarManager.getInstance().worldbook.applyScenario(e.swipeId)}'
  );
  replaceOnce(
    "toastr.error('切换开局失败: '+e.message)}})(",
    "toastr.error('切换开局失败: '+e.message)}finally{globalThis.__ARK_SCENARIO_SWITCH_BUSY__=!1}})("
  );

  // Append the self-heal module at the very end of the console bundle.
  const mapAnchor = '//# sourceMappingURL=index.js.map';
  if (result.split(mapAnchor).length !== 2) throw Error('P0 anchor: sourceMappingURL');
  result = result.replace(mapAnchor, CONSOLE_HEALTH_SNIPPET + '\n' + mapAnchor);
  return result;
}

function patchConsoleToggleBridge(source) {
  let result=source;
  const blocking='await e.init(),fi(4,';
  const background="globalThis.__ARK_CONSOLE_MANAGER_READY__=Promise.resolve().then(()=>e.init()).catch(e=>console.error('[ARK_CONSOLE] manager initialization failed:',e)),fi(4,";
  if(!result.includes(background)){
    if(result.split(blocking).length!==2)throw Error('Console manager initialization anchor is not unique');
    result=result.replace(blocking,background);
  }
  for (const action of ['add','remove']) {
    const from="document."+action+"EventListener('ark:system-toggle',pe)";
    const to="Array.from(new Set([document,window.parent?.document||document])).forEach(d=>d."+action+"EventListener('ark:system-toggle',pe))";
    if (result.includes(to)) continue;
    if (result.split(from).length!==2) throw Error('Console toggle anchor is not unique: '+action);
    result=result.replace(from,to);
  }
  return result;
}

function patchConsoleToggleDedupe(source) {
  const plain = 'pe=()=>{k.value=!k.value,w.value=c.FULL}';
  const guarded = 'pe=()=>{var pw=window.parent||window;pw.__ARK_HELPER_TOGGLE_SEQ__=(pw.__ARK_HELPER_TOGGLE_SEQ__||0)+1;k.value=!k.value,w.value=c.FULL}';
  if (source.includes(guarded)) return source;
  const parts = source.split(plain);
  if (parts.length !== 2) throw new Error('Console toggle dedupe anchor is not unique');
  return parts.join(guarded);
}

module.exports = {
  createConsoleBook, patchConsole, patchConsoleLifecycle, CONSOLE_LAYOUT_CSS,
  createConsoleRenderer, CONSOLE_HEALTH_SNIPPET, patchConsoleToggleBridge, patchConsoleToggleDedupe
};
