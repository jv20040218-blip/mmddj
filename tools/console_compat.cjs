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
#ark-ui-root .ark-play-nav button,#ark-ui-root .ark-save-page button,#ark-ui-root .ark-home-link{min-height:44px;font:inherit;font-weight:600;color:inherit;padding:5px 12px;border-radius:6px;cursor:pointer;touch-action:manipulation;pointer-events:auto}
#ark-ui-root .ark-play-nav button[aria-pressed=true]{background:var(--color-surface-container-high,#324751);border-bottom:3px solid var(--color-primary,#6ad5df)}
#ark-ui-root .ark-save-page{overflow:auto;padding:16px;min-height:0}
#ark-ui-root .ark-save-page details{padding:12px 4px;border-bottom:1px solid var(--color-outline-variant,#526873)}
#ark-ui-root .ark-save-page summary{cursor:pointer;padding:6px 0}
#ark-ui-root .ark-save-page details p{white-space:pre-wrap;overflow-wrap:anywhere}
#ark-ui-root .ark-save-page textarea,#ark-ui-root .ark-save-page input{box-sizing:border-box;width:100%;font:inherit;color:inherit;background:var(--color-surface-container,#20343f);border:1px solid var(--color-outline-variant,#697d87);padding:10px;border-radius:6px}
#ark-ui-root .ark-save-bar{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 0;background:var(--color-surface,#17232b)}
#ark-ui-root .ark-save-status{margin:0;flex:1 1 160px}
#ark-ui-root .ark-mini-button{min-height:36px;padding:4px 10px}
#ark-ui-root .ark-lock{display:flex;gap:8px;align-items:center;margin:8px 0}
#ark-ui-root .ark-lock input{width:auto;min-height:0;padding:0}
#ark-ui-root .ark-memory-row{margin:12px 0;padding-top:8px;border-top:1px solid var(--color-outline-variant,#526873)}
#ark-ui-root .ark-range{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
#ark-ui-root .ark-range input{width:4.5em;min-height:40px}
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
  // This renderer is also backported into existing cards, whose original console CSS stays intact.
  const supplemental=doc.getElementById('ark-console-memory-css')||doc.createElement('style');
  supplemental.id='ark-console-memory-css';
  supplemental.textContent=`
#ark-ui-root .ark-play-nav{grid-template-columns:1fr 1fr 1.6fr 1fr 1fr;gap:4px;padding:4px 6px}
#ark-ui-root .ark-play-nav button{padding:5px 2px;white-space:normal;overflow-wrap:anywhere}
#ark-ui-root .ark-save-page{width:100%;min-width:0;flex:1 1 auto;box-sizing:border-box;overscroll-behavior:contain;overflow-wrap:anywhere;padding:clamp(8px,2vw,16px)}
#ark-ui-root .ark-save-page :is(button,summary){touch-action:manipulation}
#ark-ui-root .ark-save-heading,#ark-ui-root .ark-memory-toolbar,#ark-ui-root .ark-source-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-start}
#ark-ui-root .ark-save-heading h3,#ark-ui-root .ark-source-line span{margin:0;flex:1 1 140px}
#ark-ui-root .ark-memory-toolbar input{flex:1 1 175px;width:0}
#ark-ui-root .ark-memory-toolbar select,#ark-ui-root .ark-preferences select{font:inherit;min-height:44px;color:inherit;background:var(--color-surface-container,#20343f);border:1px solid var(--color-outline-variant,#697d87);padding:5px 8px;border-radius:6px}
#ark-ui-root .ark-memory-toolbar button[aria-pressed=true],#ark-ui-root .ark-source-line button[aria-pressed=true]{box-shadow:inset 0 0 0 2px var(--color-primary,#6ad5df)}
#ark-ui-root .ark-memory-row textarea{display:block;margin:6px 0;min-height:5em}
#ark-ui-root .ark-memory-row blockquote{margin:8px 0;padding:8px 10px;white-space:pre-wrap;border-left:3px solid var(--color-primary,#6ad5df);max-height:35dvh;overflow:auto}
#ark-ui-root .ark-save-page summary{min-height:44px;box-sizing:border-box}
#ark-ui-root .ark-save-page textarea,#ark-ui-root .ark-save-page input{scroll-margin-block:90px}
#ark-ui-root .ark-preferences button{margin:4px 8px 4px 0}
#ark-ui-root .ark-save-page button:disabled{opacity:.65}
#ark-ui-root .ark-console-content:has(.ark-cb){touch-action:pan-x pan-y}
@media(max-width:460px){#ark-ui-root .ark-play-nav{gap:2px;padding-inline:3px}
#ark-ui-root.ark-console-fullscreen>.ark-console-toolbar{padding:4px 8px;gap:4px}
#ark-ui-root.ark-console-fullscreen>.ark-console-toolbar .ark-console-heading{padding:4px 6px}
#ark-ui-root .ark-save-page details{padding-inline:0}
#ark-ui-root .ark-save-bar{padding:4px 0}
#ark-ui-root .ark-save-page button{padding:5px 8px}}
`;
  if(!supplemental.parentNode)(doc.head||doc.documentElement).appendChild(supplemental);
  const memoryPageSize=v.ref(24),preferenceNotice=v.ref('');
  try{const n=Number(scope.localStorage.getItem('ark-console-memory-size'));if([12,24,48,96].includes(n))memoryPageSize.value=n;}catch(_){}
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
      const bookName=v.ref(''), reloadNotice=v.ref(''), loadingBook=v.ref(false), actorQuery=v.ref('');
      async function reloadMain() {
        if(loadingBook.value)return;
        const key=manager()?.currentSave()?.key;
        loadingBook.value=true;reloadNotice.value='正在读取已保存的主世界书…';
        try {
          const result=await manager().reloadMainBook();
          if(key!==manager()?.currentSave()?.key)return;
          if(!result?.ok)throw Error(result?.reason || '无法重载');
          await refreshEntries();reloadNotice.value='已载入主世界书，独立角色资料和记忆已保留。';
        } catch(e){if(key===manager()?.currentSave()?.key)reloadNotice.value=e.message;}
        finally{loadingBook.value=false;}
      }
      const rows = v.shallowRef([]), message = v.ref('正在读取本存档…');
      let request = 0, unsubscribe, saveKey = null;
      const expanded = new Set();
      const drafts=Object.create(null), view=v.ref(0);
      function poke(){view.value++;}
      function manager(){return (globalThis.__ARK_COPY_WORLDBOOK__||scope.__ARK_COPY_WORLDBOOK__)?.manager;}
      function blocksOf(draft){
        const rows=draft?.rows||[], groups=draft?.compression?.groups||[], owner=new Map(), out=[], seen=new Set();
        const indices=new Map(rows.map((row,i)=>[row.key,i]));
        for(const group of groups) for(const key of group.sources||[]) if(!owner.has(key)) owner.set(key,group);
        rows.forEach((row,index)=>{
          if(seen.has(row.key)) return;
          const group=owner.get(row.key), keys=group?.sources||[];
          const positions=keys.map(key=>indices.get(key)??-1);
          const contiguous=keys.length>1&&positions.every((n,i)=>n>=0&&(i===0||n===positions[i-1]+1))&&positions[0]===index;
          if(contiguous){keys.forEach(key=>seen.add(key));out.push({kind:'merged',text:group.text,keys,group,sources:positions.map(i=>rows[i])});return;}
          seen.add(row.key);out.push({kind:'row',row,sources:[row]});
        });
        return out;
      }
      function keysInRange(blocks,from,to){
        const start=Number(from), end=Number(to);
        if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>blocks.length||start>end)
          throw Error(blocks.length?('请选择第1条到第'+blocks.length+'条之间的区间'):'还没有可以合并的记忆');
        return blocks.slice(start-1,end).flatMap(block=>block.kind==='merged'?block.keys:[block.row.key]);
      }
      function applyDraft(id,details){
        const old=drafts[id];
        const memoryRows=(details.rows||[]).map(row=>({
          key:row.key,manual:!!row.manual,message_id:row.message_id,source_hash:row.source_hash,source_id:row.source_id,
          text:row.sections?.['经历']||'',category:row.category||'经历',duplicate:!!row.duplicate,
          pinned:!!row.pinned,savedPin:!!row.pinned
        }));
        drafts[id]={stamp:details.stamp,baseForm:details.base_form,affinity:details.affinity??0,content:details.content||'',rows:memoryRows,
          compression:details.compression||null,locked:!!details.profile_locked,add:'',from:1,to:1,notice:'',busy:false,canUndo:details.can_undo,
          query:old?.query||'',category:old?.category||'',limit:old?.limit||memoryPageSize.value,canPin:details.rows?.some(r=>'pinned' in r)};
        drafts[id].to=Math.max(1,blocksOf(drafts[id]).length);
        const row=rows.value.find(row=>row.id===id);if(row)row.affinity=details.affinity??0;
      }
      function loadDraft(id){
        try{
          const api=manager(); if(!api) throw Error('专属条目扩展尚未就绪');
          applyDraft(id,api.memoryDetails(id));
        }catch(e){drafts[id]={stamp:'',content:'',rows:[],compression:null,locked:true,add:'',from:1,to:1,notice:e.message,busy:false};}
        poke();
      }
      function collect(box,draft){
        // Filters and the render limit may hide edited rows. The draft is the authoritative form.
        const blocks=blocksOf(draft);
        return {kind:'save',affinity:box.querySelector('[data-role=affinity]')?.value??draft.affinity,content:draft.content,
          rows:blocks.filter(b=>b.kind==='row').map(b=>({key:b.row.key,text:b.row.text})),
          merges:blocks.filter(b=>b.kind==='merged').map(b=>({sources:b.keys,text:b.group.text})),
          pins:draft.rows.filter(row=>row.pinned!==row.savedPin).map(row=>({key:row.key,pinned:row.pinned})),
          add:draft.add||'',locked:draft.locked};
      }
      function sourceName(row){
        return row.manual?'手工补记':row.message_id==null?'旧记录':'来源楼层 '+row.message_id;
      }
      function previewSource(row) {
        if(row.manual)return '手工补记，无对应楼层。';
        if(row.message_id==null||!Number.isInteger(Number(row.message_id)))return '这条旧记忆没有记录来源楼层。';
        const plugin=globalThis.__ARK_COPY_WORLDBOOK__||scope.__ARK_COPY_WORLDBOOK__;
        if(plugin?.host?.identity()?.key!==saveKey)return '聊天已切换，请刷新。';
        const context=scope.SillyTavern?.getContext?.();
        const msg=context?.chat?.[Number(row.message_id)];
        if(row.source_id&&msg?.extra?.ark_memory_message_id!==row.source_id)return '来源楼层已变化，请刷新条目。';
        const element=doc.querySelector('#chat .mes[mesid="'+Number(row.message_id)+'"] .mes_text');
        const visible=element?.innerText?.trim();
        return visible||'该楼层还未显示，请在聊天中展开较早的消息。';
      }
      function renderMemories(draft,blocks) {
        const q=draft.query.trim().toLowerCase(),selected=draft.category;
        const found=blocks.filter(b=>{
          if(selected&&!(selected==='已合并'?b.kind==='merged':b.sources.some(row=>
            selected==='置顶'?row.pinned:selected==='疑似重复'?row.duplicate:selected==='手工补记'?row.manual:row.category===selected)))return false;
          return !q||String(b.text||'').toLowerCase().includes(q)||b.sources.some(row=>
            [row.text,sourceName(row),row.category].join(' ').toLowerCase().includes(q));
        });
        const update=(field,value)=>{draft[field]=value;draft.limit=memoryPageSize.value;poke();};
        const choices=['置顶','承诺','关系','知情范围','当前状态','经历','手工补记','已合并','疑似重复'];
        const list=[h('div',{class:'ark-memory-toolbar'},[
          h('input',{type:'search','aria-label':'搜索记忆或来源楼层',placeholder:'搜索记忆或来源楼层',value:draft.query,
            onCompositionstart:e=>{draft.composing=true;},onCompositionend:e=>{draft.composing=false;update('query',e.target.value);},
            onInput:e=>{if(!draft.composing&&!e.isComposing)update('query',e.target.value);}}),
          h('select',{'aria-label':'筛选记忆',value:selected,onChange:e=>update('category',e.target.value)},[
            h('option',{value:''},'全部记忆'),...choices.map(label=>h('option',{value:label},label))]),
          h('span',{role:'status'},found.length+' / '+blocks.length+' 条'),
          (selected||q)?h('button',{type:'button',onClick:()=>{draft.category='';update('query','');}},'清空筛选'):null
        ])];
        if(!found.length)list.push(h('p',null,'没有匹配的记忆。'));
        for(const block of found.slice(0,draft.limit)){
          const merged=block.kind==='merged',key=merged?block.keys.join('|'):block.row.key;
          const pinned=block.sources.every(row=>row.pinned);
          const label=merged?'已合并 · '+block.keys.length+' 条':sourceName(block.row)+' · '+block.row.category+
            (block.row.duplicate?' · 疑似重复':'')+(!block.row.manual&&!block.row.source_hash?' · 旧记录，来源待核对':'');
          list.push(h('div',{class:'ark-memory-row',key},[
            h('div',{class:'ark-source-line'},[
              h('span',null,block.n+'. '+label),
              draft.canPin?h('button',{type:'button','aria-pressed':String(pinned),disabled:draft.busy,onClick:()=>{
                for(const row of block.sources)row.pinned=!pinned;
                draft.notice='置顶变更尚未保存，点击「保存全部」生效。';poke();
              }},pinned?'取消置顶':'置顶'):null,
              (merged||(!block.row.manual&&block.row.message_id!=null))?h('button',{type:'button','aria-expanded':String(draft.sourceKey===key),onClick:()=>{
                draft.sourceKey=draft.sourceKey===key?null:key;poke();
              }},draft.sourceKey===key?'收起来源':'查看来源'):null
            ]),
            draft.sourceKey===key?h('blockquote',null,merged?block.sources.map(row=>sourceName(row)+' · '+row.text).join('\n'):previewSource(block.row)):null,
            merged?h('textarea',{rows:3,'aria-label':'第'+block.n+'条合并记忆','data-sources':JSON.stringify(block.keys),value:block.text,onInput:e=>{block.group.text=e.target.value;}})
              :h('textarea',{rows:3,'aria-label':'第'+block.n+'条记忆','data-key':block.row.key,value:block.row.text,onInput:e=>{block.row.text=e.target.value;}}),
            merged?null:h('button',{type:'button',class:'ark-mini-button','data-delete':block.row.key,disabled:draft.busy,onClick:deleteRow},'删除')
          ]));
        }
        if(found.length>draft.limit)list.push(h('button',{type:'button',onClick:()=>{draft.limit+=memoryPageSize.value;poke();}},
          '加载更多记忆（还剩 '+(found.length-draft.limit)+' 条）'));
        return list;
      }
      async function runEdit(id,task){
        const draft=drafts[id]; if(!draft||draft.busy){if(draft){draft.notice='正在处理，请稍候';poke();}return;}
        draft.busy=true; poke();
        try{await task(draft);}catch(e){const current=drafts[id]||draft;current.notice=e.message;current.busy=false;}
        poke();
      }
      function saveAll(event){
        const box=event.currentTarget.closest('details'), id=box?.getAttribute('data-id'), draft=drafts[id];
        if(!draft) return;
        const change=collect(box,draft);
        draft.affinity=change.affinity; draft.content=change.content; draft.add=change.add; draft.locked=change.locked; draft.notice='正在保存…';
        return runEdit(id,async()=>{
          const next=await manager().editMemory(id,change,draft.stamp);
          applyDraft(id,next); drafts[id].notice='已保存';
        });
      }
      function deleteRow(event){
        const box=event.currentTarget.closest('details'), id=box?.getAttribute('data-id'), key=event.currentTarget.getAttribute('data-delete');
        const draft=drafts[id]; if(!draft) return;
        const change=collect(box,draft); change.deleted=[key]; change.rows=change.rows.filter(row=>row.key!==key);change.pins=change.pins.filter(row=>row.key!==key);
        draft.notice='正在删除…';
        return runEdit(id,async()=>{
          const next=await manager().editMemory(id,change,draft.stamp);
          applyDraft(id,next); drafts[id].notice='已删除';
        });
      }
      function undoEdit(event){
        const id=event.currentTarget.closest('details')?.getAttribute('data-id'), draft=drafts[id];
        if(!draft) return; draft.notice='正在撤销…';
        return runEdit(id,async()=>{
          const next=await manager().editMemory(id,{kind:'undo'},draft.stamp);
          applyDraft(id,next); drafts[id].notice='已撤销';
        });
      }
      function compressSelection(event){
        const box=event.currentTarget.closest('details'), id=box?.getAttribute('data-id'), draft=drafts[id];
        if(!draft) return;
        let keys;
        try{keys=keysInRange(blocksOf(draft),box.querySelector('[data-role=from]').value,box.querySelector('[data-role=to]').value);}
        catch(e){draft.notice=e.message;poke();return;}
        const change=collect(box,draft); draft.notice='正在保存并合并…';
        return runEdit(id,async()=>{
          const saved=await manager().editMemory(id,change,draft.stamp);
          applyDraft(id,saved);
          const next=await manager().compressRange(id,keys);
          applyDraft(id,next); drafts[id].notice='已合并所选记忆';
        });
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
          if(saveKey!==identity.key){saveKey=identity.key;actorQuery.value='';bookName.value='';reloadNotice.value='';expanded.clear();for(const key of Object.keys(drafts))delete drafts[key];}
          if (!identity.chat) throw Error('请先打开聊天');
          const pointer = await host.prepare(identity.chat);
          if (ticket !== request || host.identity().key !== identity.key) return;
          bookName.value=pointer.book||'';
          const records = pointer.book ? (host.readRoster?.(identity.chat)||plugin.loadSidecar(identity.chat)).characters || {} : {};
          const entries = pointer.book ? host.readBookIndex?.(pointer.book)||host.readBook(pointer.book)||[] : [];
          const byId=new Map(),byUid=new Map();
          for(const entry of entries){
            if(entry.character_id&&!entry.memory_shadow&&!byId.has(entry.character_id))byId.set(entry.character_id,entry);
            if(entry.uid!=null)byUid.set(String(entry.uid),entry);
          }
          rows.value = Object.entries(records).filter(([,rec]) =>
            rec.memory_enabled || plugin.archiveProtection.hasIndependentEntry(rec)).map(([id,rec]) => {
            const entry = byId.get(id)||(rec.clone_uid!=null&&byUid.get(String(rec.clone_uid)));
            return { id, name: rec.canonical_name || id, affinity:plugin.affinityScore?.(rec)??0,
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
      return () => {
        view.value;
        if(ui.tab.value==='world')return h('section',{class:'ark-save-page'},[
          h('h3',null,'本存档的世界书'),
          h('p',null,bookName.value||message.value||'尚未绑定世界书'),
          h('p',null,'专属条目 '+rows.value.length+' 个，已启用 '+rows.value.filter(r=>r.enabled).length+' 个。'),
          h('p',null,'重新载入会把主世界书的新资料带到当前聊天，保留独立角色资料与记忆。'),
          h('div',{class:'ark-memory-toolbar'},[
            h('button',{type:'button',onClick:refreshEntries},'刷新'),
            h('button',{type:'button',disabled:loadingBook.value||!bookName.value,onClick:reloadMain},'重新载入主世界书')
          ]),reloadNotice.value?h('p',{role:'status'},reloadNotice.value):null
        ]);
        const matches=rows.value.filter(row=>row.name.toLowerCase().includes(actorQuery.value.trim().toLowerCase()));
        return h('section', {class:'ark-save-page'}, [
        h('div', {class:'ark-save-heading'}, [h('h3',null,'本存档的专属条目'), h('button',{type:'button',onClick:refreshEntries},'刷新'), h('button',{type:'button',disabled:loadingBook.value,onClick:reloadMain},'重新载入主世界书')]),
        bookName.value?h('p',null,'本档世界书：'+bookName.value):null,
        reloadNotice.value?h('p',{role:'status'},reloadNotice.value):null,
        message.value ? h('p',{role:'status'},message.value) : null,
        rows.value.length?h('input',{type:'search','aria-label':'搜索专属角色',placeholder:'搜索专属角色',value:actorQuery.value,
          onCompositionend:e=>{actorQuery.value=e.target.value;},onInput:e=>{if(!e.isComposing)actorQuery.value=e.target.value;}}):null,
        rows.value.length&&!matches.length?h('p',{role:'status'},'没有匹配的专属角色。'):null,
        ...matches.map(r => {
          const draft=expanded.has(r.id)?drafts[r.id]:null;
          const blocks=draft?blocksOf(draft).map((block,index)=>({...block,n:index+1})):[];
          return h('details',{'data-id':r.id,key:r.id,open:expanded.has(r.id),onToggle:e=>{if(e.target!==e.currentTarget)return;if(e.target.open){expanded.add(r.id);if(!drafts[r.id])loadDraft(r.id);}else expanded.delete(r.id);}},[
            h('summary',null,r.name + (r.enabled ? '' : '（未启用）') + ' · 对玩家好感 '+r.affinity+'/100'),
            draft?h('div',{class:'ark-entry-editor'},[
              h('div',{class:'ark-save-bar'},[
                h('button',{type:'button',class:'ark-save-all',disabled:draft.busy||!draft.stamp,onClick:saveAll},'保存全部'),
                h('button',{type:'button',class:'ark-mini-button',disabled:draft.busy||draft.canUndo===false||!draft.stamp,onClick:undoEdit},'撤销'),
                draft.notice?h('p',{role:'status',class:'ark-save-status'},draft.notice):null
              ]),
              h('label',{for:'ark-affinity-'+r.id},'对玩家好感度（0–100）'),
              h('input',{id:'ark-affinity-'+r.id,type:'number','data-role':'affinity',min:'0',max:'100',step:'1',
                value:draft.affinity,onInput:e=>{draft.affinity=e.target.value;}}),
              h('p',null,'保存后以此数值为起点，后续互动继续累计；修改仅影响本存档。'),
              draft.baseForm?h('p',null,'基础档案：'+draft.baseForm.label+'。可在角色的形态列表中更换。'):null,
              h('textarea',{'data-role':'profile',key:draft.stamp+':profile',rows:Math.min(18,Math.max(8,String(draft.content).split('\n').length)),value:draft.content,onInput:e=>{draft.content=e.target.value;}}),
              h('label',{class:'ark-lock'},[h('input',{type:'checkbox','data-role':'lock',checked:!draft.locked,onChange:e=>{draft.locked=!e.target.checked;}}),'允许剧情改写资料']),
              h('h3',null,'逐条记忆'),
              blocks.length?null:h('p',null,'还没有逐条记忆。'),
              ...(blocks.length?renderMemories(draft,blocks):[]),
              h('label',null,['补记一条',h('textarea',{rows:2,'data-role':'add',value:draft.add||'',onInput:e=>{draft.add=e.target.value;}})]),
              blocks.length&&(draft.query?.trim()||draft.category)?h('p',null,'清空筛选后，可按原编号合并记忆。'):blocks.length?h('div',{class:'ark-range'},[
                '从第',h('input',{type:'number','data-role':'from',min:'1',max:String(blocks.length),value:draft.from,onInput:e=>{draft.from=e.target.value;}}),
                '条到第',h('input',{type:'number','data-role':'to',min:'1',max:String(blocks.length),value:draft.to,onInput:e=>{draft.to=e.target.value;}}),
                '条',h('button',{type:'button',class:'ark-mini-button',onClick:compressSelection},'合并压缩')
              ]):null
            ]):expanded.has(r.id)?h('p',{role:'status'},'正在读取…'):null
          ]);
        })
      ]);
      };
    }
  };
  return function renderConsole() {
    const tab = ({ dashboard: 'misc', settings: 'archive', worldbook: 'characters' })[ui.tab.value] || ui.tab.value;
    let content;
    if (tab === 'archive'||tab==='world') content = component(archivePage);
    else if (tab==='preferences') {
      const stage=scope.__ARK_INDEPENDENT_STAGE__||globalThis.__ARK_INDEPENDENT_STAGE__;
      content=h('section',{class:'ark-save-page ark-preferences'},[
        h('h3',null,'显示设置'),
        h('label',null,['每次展开记忆条数 ',h('select',{value:memoryPageSize.value,onChange:e=>{
          memoryPageSize.value=Number(e.target.value);
          try{scope.localStorage.setItem('ark-console-memory-size',String(memoryPageSize.value));preferenceNotice.value='已保存在此设备上。';}
          catch(_){preferenceNotice.value='此设备不支持保存显示偏好，本次打开期间有效。';}
        }},[12,24,48,96].map(n=>h('option',{value:n},String(n))))]),
        h('p',null,'只影响显示，不会删除记忆或改变发送给模型的内容。'),
        stage?.open?h('h3',null,'独立演出'):null,
        ...(stage?.open?[['player','打开剧情播放器'],['starter','开局生成器'],['music','背景与声音']].map(([mode,label])=>
          h('button',{type:'button',onClick:async()=>{try{await stage.open(mode);}catch(e){preferenceNotice.value=e.message;}}},label)):[]),
        preferenceNotice.value?h('p',{role:'status'},preferenceNotice.value):null
      ]);
    }
    else if (tab === 'characters') content = component(panes.Lore, { onClosePanel: ui.closePanel });
    else if (tab === 'home') content = component(panes.Dashboard, { onNavigate: id => { ui.tab.value = id; } });
    else content = component(panes.Tools);
    const footer = [h('nav', {class:'ark-play-nav','aria-label':'控制台页面'},
      [['misc','剧情'],['characters','角色'],['archive','存档条目'],['world','世界'],['preferences','设置']].map(([id,label]) =>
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
      const currentBook=(globalThis.__ARK_COPY_WORLDBOOK__||globalThis.parent?.__ARK_COPY_WORLDBOOK__)?.host?.openingBook?.(book) || api;
      let changes = [], desired;
      await currentBook.write(book, entries => {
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
      const actual = new Map((await currentBook.read(book)).map(e => [e.uid, !!e.enabled]));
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
  return require('./console_mount_events.cjs').patchDuplicateMounts(result);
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
