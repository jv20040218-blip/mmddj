'use strict';

// 世界书角色管理：搜索 + 两排立绘总览 + 单角色操纵页。
// 挂在原世界书入口（worldbook_entrance.js 找到宿主），只通过 manager 读写当前存档副本。

const PANEL_CSS = `
.ark-cb{--cb-fg:var(--color-on-surface,#e8f2f7);--cb-bg:var(--color-surface,#101a20);--cb-panel:var(--color-surface-container,#16242c);--cb-line:var(--color-outline-variant,#3d5561);--cb-accent:var(--color-primary,#62cdd2);--cb-muted:var(--color-on-surface-variant,#9fb4c0);box-sizing:border-box;display:flex;flex-direction:column;min-height:0;height:100%;width:100%;background:var(--cb-bg);color:var(--cb-fg);font:16px/1.5 var(--font-body,system-ui,"Microsoft YaHei",sans-serif);position:relative}
.ark-cb *{box-sizing:border-box;min-width:0}
.ark-cb button,.ark-cb dd{overflow-wrap:anywhere}
.ark-cb .ark-cb-card{padding:0}
.ark-cb .ark-cb-chip{flex-shrink:0;white-space:nowrap;padding:6px 10px}
.ark-cb .ark-cb-arrow{padding:0}
.ark-cb .ark-cb-tools input:focus-visible{outline:2px solid var(--cb-accent);outline-offset:1px}
.ark-cb button{font:inherit;color:inherit;background:var(--cb-panel);border:1px solid var(--cb-line);border-radius:10px;padding:8px 12px;min-height:44px;cursor:pointer}
.ark-cb button:focus-visible{outline:2px solid var(--cb-accent);outline-offset:2px}
.ark-cb button[disabled]{opacity:.45;cursor:default}
.ark-cb-top{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--cb-line);flex:0 0 auto;flex-wrap:wrap}
.ark-cb-title{margin:0;font-size:22px;font-weight:600;flex:1 1 auto;min-width:0}
.ark-cb-scope{color:var(--cb-muted);font-size:13px;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ark-cb-x{margin-left:auto}
.ark-cb-tools{display:flex;gap:8px;padding:8px 12px;flex:0 0 auto;flex-wrap:wrap;align-items:center}
.ark-cb-tools input[type=search]{flex:1 1 220px;min-height:44px;border-radius:10px;border:1px solid var(--cb-line);background:var(--cb-panel);color:var(--cb-fg);padding:0 12px;font:inherit}
.ark-cb-chips{display:flex;gap:6px;overflow-x:auto;max-width:100%;overscroll-behavior-x:contain;padding:2px}
.ark-cb-chip{min-height:36px;padding:4px 12px;border-radius:999px}
.ark-cb-chip[aria-pressed=true]{border-color:var(--cb-accent);color:var(--cb-accent)}
.ark-cb-count{color:var(--cb-muted);font-size:13px;margin-left:auto}
.ark-cb-rows{position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:stretch;container-type:size}
.ark-cb-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:44px;height:64px;min-height:64px;padding:0;opacity:.85}
.ark-cb-arrow[data-dir=prev]{left:2px}.ark-cb-arrow[data-dir=next]{right:2px}
.ark-cb-viewport{overflow-x:auto;overflow-y:auto;width:100%;scroll-padding-inline:50px;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}
.ark-cb-track{display:flex;gap:12px;padding:12px 50px;width:max-content;min-height:100%;align-items:center}
.ark-cb-col{display:grid;align-self:flex-start;gap:12px;flex:0 0 auto;width:148px}
.ark-cb-card{position:relative;width:100%;height:220px;height:min(220px,max(108px,(100cqh - 36px)/2));padding:0;overflow:hidden;border-radius:12px;background:#0c1419;display:flex;align-items:flex-end;border:2px solid transparent}
.ark-cb-card[aria-current=true]{border-color:var(--cb-accent)}
.ark-cb-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center bottom;background:#0c1419}
.ark-cb-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:40px;color:#3d5561}
.ark-cb-name{color:#fff;position:relative;z-index:2;width:100%;padding:16px 8px 8px;text-align:left;background:linear-gradient(to top,rgba(6,12,16,.95) 30%,rgba(6,12,16,.55) 70%,transparent);font-weight:600;font-size:15px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ark-cb-meta{position:absolute;top:6px;left:6px;right:6px;z-index:2;display:flex;gap:4px;flex-wrap:wrap;font-size:11px}
.ark-cb-tag{padding:1px 6px;border-radius:999px;background:rgba(6,12,16,.78);border:1px solid rgba(255,255,255,.16)}
.ark-cb-tag.warn{border-color:#c98a2a;color:#f0b354}
.ark-cb-hint{flex:0 0 auto;padding:6px 12px;color:var(--cb-muted);font-size:13px;border-top:1px solid var(--cb-line);padding-bottom:max(6px,env(safe-area-inset-bottom))}
.ark-cb-empty{padding:16px;color:var(--cb-muted)}
.ark-cb-error{margin:8px 12px;padding:10px 12px;border-radius:10px;border:1px solid #a34747;background:#2a1717;color:#ffd9d9}
.ark-cb-ok{margin:8px 12px;padding:10px 12px;border-radius:10px;border:1px solid #2f7a5a;background:#12251d;color:#b8f0d5}
.ark-cb-modal-layer{position:absolute;inset:0;z-index:10;background:#080d14;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}
.ark-cb-modal{width:min(560px,100%);max-height:100%;overflow:auto;background:var(--cb-panel);border:2px solid var(--cb-accent);border-radius:14px;padding:20px;color:var(--cb-text)}
.ark-cb-modal p{line-height:1.7}
.ark-cb-actor{position:relative;display:flex;flex-direction:column;min-height:0;height:100%}
.ark-cb-actorbody{display:grid;grid-template-columns:minmax(180px,1fr) minmax(0,2fr);gap:12px;padding:12px;min-height:0;flex:1 1 auto;overflow:hidden}
.ark-cb-figure{display:flex;flex-direction:column;gap:8px;min-height:0}
.ark-cb-figure .ark-cb-big{position:relative;flex:1 1 auto;min-height:180px;border-radius:12px;background:#0c1419;overflow:hidden}
.ark-cb-big img{width:100%;height:100%;object-fit:contain}
.ark-cb-panes{display:flex;flex-direction:column;min-height:0}
.ark-cb-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.ark-cb-tabs button[aria-selected=true]{border-color:var(--cb-accent);color:var(--cb-accent)}
.ark-cb-pane{overflow:auto;min-height:0;flex:1 1 auto;display:flex;flex-direction:column;gap:8px;padding-right:4px}
.ark-cb-form{display:flex;gap:10px;align-items:center;padding:10px;border:1px solid var(--cb-line);border-radius:10px;background:var(--cb-panel);cursor:pointer;min-height:56px}
.ark-cb-form[aria-current=true]{border-color:var(--cb-accent)}
.ark-cb-form small{color:var(--cb-muted)}
.ark-cb-actions{display:flex;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--cb-line);margin-top:8px}
.ark-cb-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:14px}
.ark-cb-kv dt{color:var(--cb-muted)}.ark-cb-kv dd{margin:0}
.ark-cb-note{color:var(--cb-muted);font-size:13px}
@media (max-width:720px){
.ark-cb-col{width:124px}
.ark-cb-card{height:182px;height:min(182px,max(108px,(100cqh - 36px)/2))}
.ark-cb-tools{gap:5px;padding:6px 8px}
.ark-cb-top{gap:5px;padding:6px 8px}
.ark-cb-scope{max-width:32%}
.ark-cb .ark-cb-tools input[type=search]{flex:1 1 136px;width:0}
.ark-cb .ark-cb-tools button{padding:5px 8px}
.ark-cb .ark-cb-chips{flex-basis:100%}
.ark-cb-figure .ark-cb-kv{font-size:13px}
.ark-cb .ark-cb-actorbody{grid-template-rows:auto auto;align-content:start}
.ark-cb .ark-cb-pane{overflow:visible;padding-bottom:max(8px,env(safe-area-inset-bottom))}
.ark-cb .ark-cb-figure .ark-cb-big{height:clamp(115px,24dvh,210px);min-height:115px;flex:0 0 auto}
.ark-cb-actorbody{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr);overflow:auto}
.ark-cb-figure .ark-cb-big{min-height:150px;max-height:34vh}
.ark-cb-title{font-size:18px}}
.ark-cb-track[data-rows="1"] .ark-cb-card{height:156px;height:min(220px,max(94px,100cqh - 24px))}
.ark-cb .ark-cb-summary{display:flex;align-items:baseline;gap:10px;padding:0 12px 4px;flex-wrap:wrap}
.ark-cb .ark-cb-summary details{flex:1 1 145px}
.ark-cb .ark-cb-summary details[open]{max-height:22dvh;overflow:auto}
.ark-cb .ark-cb-summary summary{cursor:pointer}
.ark-cb .ark-cb-count{white-space:nowrap}
.ark-cb .ark-cb-tag{color:#fff}
@media (max-height:510px){
.ark-cb .ark-cb-tools,.ark-cb .ark-cb-top{padding-block:3px}
.ark-cb .ark-cb-rows{min-height:118px}
.ark-cb{overflow-y:auto}
.ark-cb .ark-cb-hint{display:none}
.ark-cb .ark-cb-actorbody{overflow:auto;min-height:100px}
}
`;

function ensureCss(doc) {
  if (!doc || !doc.getElementById) return;
  if (doc.getElementById('ark-cb-css')) return;
  const style = doc.createElement('style');
  style.id = 'ark-cb-css';
  style.textContent = PANEL_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

function h(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const value = attrs[key];
      if (value == null || value === false) continue;
      if (key === 'text') node.textContent = String(value);
      else if (key === 'class') node.className = value;
      else if (key === 'style') node.setAttribute('style', value);
      else if (key === 'onclick') node.addEventListener('click', value);
      else if (key === 'oninput') node.addEventListener('input', value);
      else if (key === 'onwheel') node.addEventListener('wheel', value, { passive: false });
      else node.setAttribute(key, value === true ? '1' : String(value));
    }
  }
  for (const child of children || []) {
    if (child == null || child === false) continue;
    node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
  }
  return node;
}

// 立绘：同一 actor 的当前形态优先；匹配不到就如实占位，不拿别的时期冒充满分匹配。
function makePortraitResolver(data) {
  const portraits = Array.isArray(data?.portraits) ? data.portraits : data?.portraits?.portraits || [];
  const byName = new Map();
  for (const p of portraits) {
    for(const key of new Set([p.canonical_name,p.actor_id].filter(Boolean))){
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(p);
    }
  }
  const rank = p => (p.applicability && p.applicability.kind === '立绘' ? 0 : 10) +
    ((p.variant || p.applicability?.variant_label) === '默认' ? 0 : 1);
  return function resolve(actor, standard = false) {
    if (!actor) return { url: null, reason: 'no_actor' };
    const list = (byName.get(actor.canonical_name) || byName.get(actor.name) || byName.get(actor.actor_id) || []).slice().sort((a, b) => rank(a) - rank(b));
    if (!list.length) return { url: null, reason: 'no_portrait_asset' };
    if (standard) {
      const base = list[0];
      return { url: base.image_url, variant: base.variant, exact: true, kind: base.applicability?.kind };
    }
    for (const label of [actor.base_form_label, actor.current_form, actor.default_form].filter(Boolean)) {
      const hit = list.find(p => (p.variant || (p.applicability && p.applicability.variant_label)) === label);
      if (hit) return { url: hit.image_url, variant: hit.variant, exact: true, kind: hit.applicability && hit.applicability.kind };
    }
    const base = list.find(p => p.applicability && p.applicability.kind === '立绘') || list[0];
    return { url: base.image_url, variant: base.variant, exact: false, kind: base.applicability && base.applicability.kind, reason: 'variant_not_matched' };
  };
}

function createCharacterBookPanel(options) {
  const opts = options || {};
  const state = opts.state;
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  if (!state) throw new Error('CharacterBookPanel requires state');
  if (!doc) throw new Error('CharacterBookPanel requires document');

  const resolvePortrait = makePortraitResolver(opts.data || null);
  function supplement(element, actor, standard, fallback) {
    try {
      const win=doc.defaultView;
      const stage=win?.__ARK_INDEPENDENT_STAGE__ || win?.parent?.__ARK_INDEPENDENT_STAGE__;
      stage?.enhancePortrait(element,actor,standard,fallback);
    } catch (_) {}
  }
  let root = null, inner = null;
  let view = 'overview', selected = null, tab = 'forms';
  let search = '', filter = 'all', pendingForm = null, busy = false, message = null, lastSwitch = null;
  let createDraft = { name:'', content:'' };
  let lastStride=160, lastRows=2;
  let scrollX = 0, disposeOverview = null, pendingStamp = null;
  function release(node) {
    try { const win=doc.defaultView;(win?.__ARK_INDEPENDENT_STAGE__||win?.parent?.__ARK_INDEPENDENT_STAGE__)?.releasePortraits(node); } catch (_) {}
  }

  function run(fn) {
    if (busy) return;
    busy = true; message = null; render();
    return Promise.resolve()
      .then(fn)
      .catch(e => { message = { kind: 'err', text: '操作未完成：' + (e && e.message ? e.message : String(e)) }; })
      .then(() => { busy = false; if (root) render(); });
  }

  function characters() {
    const list = state.listCharacters();
    if (!list || !list.ok) return { ok: false, reason: (list && list.reason) || 'unreadable', items: [] };
    return { ok: true, items: list.characters || [] };
  }

  function normalized(value) { return String(value || '').normalize('NFKC').trim().toLowerCase(); }
  function indexText(actor) {
    return normalized([actor.name,actor.canonical_name,actor.alias,...[].concat(actor.aliases||[]),
      actor.current_form,actor.default_form,actor.base_form_label,
      ...(actor.forms||[]).map(f=>f.label),...(actor.entries||[]).map(e=>e.label)].filter(Boolean).join(' '));
  }

  function close() {
    if (opts.onClose) { try { return opts.onClose(); } catch (_) {} }
    disposeOverview?.();disposeOverview=null;release(inner);
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root=null;
  }

  // ---------- overview ----------
  function renderOverview() {
    const box = h(doc, 'div', { class: 'ark-cb' }, []);
    const cur = state.currentSave ? state.currentSave() : { ok: false };
    const scope = cur && cur.ok ? String(cur.key || '').slice(0, 42) : '未绑定当前聊天';
    box.appendChild(h(doc, 'header', { class: 'ark-cb-top' }, [
      h(doc, 'h3', { class: 'ark-cb-title', text: '世界书 · 角色管理' }),
      h(doc, 'span', { class: 'ark-cb-scope', text: scope, title: cur && cur.ok ? cur.key : '' }),
      h(doc, 'button', { class: 'ark-cb-x', type: 'button', 'aria-label': '关闭角色管理', text: '关闭 ×', onclick: close })
    ]));
    if (message) box.appendChild(h(doc, 'div', { class: message.kind === 'ok' ? 'ark-cb-ok' : 'ark-cb-error', role: message.kind === 'ok' ? 'status' : 'alert', text: message.text }, []));

    const input = h(doc, 'input', { type: 'search', placeholder: '搜索角色、别名或形态', 'aria-label': '搜索角色、别名或形态', value: search }, []);
    const all = characters();
    const index = new Map();
    const chips = h(doc,'div',{class:'ark-cb-chips'});
    const options = [['全部','all'], ['当前剧情','story'], ['独立记忆','memory'], ['已启用','enabled'], ['手动','manual']];
    for (const [label,id] of options) chips.appendChild(h(doc,'button',{type:'button',class:'ark-cb-chip',
      text:label,'data-filter':id,'aria-pressed':String(filter===id),onclick:()=>{if(filter!==id){filter=id;refresh(true);}}}));
    let composing = false;
    function commitSearch() {
      if (input.value===search) return;
      search=input.value;
      refresh(true);
    }
    input.addEventListener('compositionstart',()=>{composing=true;});
    input.addEventListener('compositionend',()=>{composing=false;commitSearch();});
    input.addEventListener('input',e=>{if(!composing&&!e.isComposing)commitSearch();});
    box.appendChild(h(doc,'div',{class:'ark-cb-tools'},[input,
      h(doc,'button',{type:'button',text:'清空',onclick:()=>{input.value='';commitSearch();input.focus();}}),
      state.createIndependent?h(doc,'button',{type:'button',text:'新建角色资料',onclick:()=>{createDraft={name:search||'',content:''};view='create';render();}}):null,
      chips]));
    if (!all.ok) {
      box.appendChild(h(doc,'div',{class:'ark-cb-error',role:'alert',text:'无法读取角色列表：'+all.reason}));
      box.appendChild(h(doc,'button',{type:'button',text:'重试',onclick:render}));
      return box;
    }
    const count = h(doc,'span',{class:'ark-cb-count',role:'status','aria-live':'polite'});
    const help = h(doc,'details',{class:'ark-cb-note'},[
      h(doc,'summary',{text:'筛选与自动启用说明'}),
      h(doc,'p',{text:'当前剧情包含本篇尚未出场的角色。独立记忆仅显示已建档角色。已启用以本存档副本为准，手动显示已锁定的角色。当前场景人物优先触发，其余按姓名关键词触发。'})
    ]);
    if (cur?.story?.missing_names?.length) help.appendChild(h(doc,'p',{
      text:'本篇缺少可用角色条目：'+cur.story.missing_names.join('、')+'。可补充资料后再使用。'
    }));
    box.appendChild(h(doc,'div',{class:'ark-cb-summary'},[help,count]));
    const empty = h(doc,'div',{class:'ark-cb-empty'},[
      h(doc,'p',{text:'没有匹配的角色。'}),
      h(doc,'button',{type:'button',text:'清空筛选',onclick:()=>{input.value=search='';filter='all';refresh(true);input.focus();}})
    ]);
    const track=h(doc,'div',{class:'ark-cb-track'});
    const viewport=h(doc,'div',{class:'ark-cb-viewport',tabindex:'0','aria-label':'角色立绘，左右滑动或使用方向键浏览'},[track]);
    const prev=h(doc,'button',{class:'ark-cb-arrow',type:'button','data-dir':'prev','aria-label':'上一列',text:'‹'});
    const next=h(doc,'button',{class:'ark-cb-arrow',type:'button','data-dir':'next','aria-label':'下一列',text:'›'});
    const rows=h(doc,'div',{class:'ark-cb-rows'},[prev,viewport,next]);
    const hint=h(doc,'div',{class:'ark-cb-hint'});
    box.appendChild(empty);box.appendChild(rows);box.appendChild(hint);
    let results=[], perColumn=lastRows, stride=lastStride, frame=0, observer=null, disposed=false;
    const win=doc.defaultView;
    const visible=new Map();
    function removeColumn(i,col){release(col);col.remove();visible.delete(i);}
    function paint(){
      if(disposed||!results.length)return;
      const height=viewport.clientHeight, width=viewport.clientWidth||win?.innerWidth||800;
      const desired=height?(height<260?1:2):perColumn;
      if(desired!==perColumn){
        scrollX=Math.floor(scrollX/stride)*perColumn*stride/desired;
        lastRows=perColumn=desired;visible.forEach((col,i)=>removeColumn(i,col));
      }
      track.setAttribute('data-rows',String(perColumn));
      const total=Math.ceil(results.length/perColumn);
      const start=Math.max(0,Math.min(total-1,Math.floor(scrollX/stride)-2));
      const end=Math.min(total,start+Math.ceil(width/stride)+6);
      // Padding accounts for offscreen columns. Keep common nodes and their loaded portraits.
      track.style.paddingLeft=(50+start*stride)+'px';
      track.style.paddingRight=(50+(total-end)*stride)+'px';
      visible.forEach((col,i)=>{if(i<start||i>=end)removeColumn(i,col);});
      let anchor=null;
      for(let i=end-1;i>=start;i--){
        let col=visible.get(i);
        if(!col){
          const at=i*perColumn;
          col=h(doc,'div',{class:'ark-cb-col','data-col':i},[card(results[at]),
            perColumn===2&&results[at+1]?card(results[at+1]):null]);
          visible.set(i,col);track.insertBefore(col,anchor);
        }
        anchor=col;
      }
      if(viewport.clientWidth){
        const measured=anchor.getBoundingClientRect().width+12;
        if(measured>12&&measured!==stride){
          scrollX=scrollX*measured/stride;lastStride=stride=measured;paint();return;
        }
        if(Math.abs(viewport.scrollLeft-scrollX)>1)viewport.scrollLeft=scrollX;
        scrollX=viewport.scrollLeft;
      }
      const first=Math.max(1,Math.min(total,Math.floor(scrollX/stride)+1));
      hint.textContent='第 '+first+' / '+total+' 列 · 左右滑动浏览';
      prev.disabled=scrollX<=0;
      next.disabled=viewport.clientWidth>0&&scrollX+viewport.clientWidth>=viewport.scrollWidth-1;
    }
    function schedule(){
      if(disposed||frame)return;
      if(!win?.requestAnimationFrame){paint();return;}
      frame=win.requestAnimationFrame(()=>{frame=0;paint();});
    }
    function refresh(reset){
      if(reset)scrollX=0;
      const q=normalized(search);
      results=all.items.filter(a=>{
        if(filter==='enabled'&&!a.current_form||filter==='story'&&!a.in_story||filter==='memory'&&!a.memory_enabled||filter==='manual'&&!a.manual_locked)return false;
        if(!q)return true;
        if(!index.has(a))index.set(a,indexText(a));
        return index.get(a).includes(q);
      });
      for(const btn of chips.children)btn.setAttribute('aria-pressed',String(btn.getAttribute('data-filter')===filter));
      count.textContent='共 '+results.length+' / '+all.items.length+' 个角色';
      empty.style.display=results.length?'none':'';
      rows.style.display=results.length?'':'none';
      hint.hidden=!results.length;
      visible.forEach((col,i)=>removeColumn(i,col));
      paint();schedule();
    }
    prev.addEventListener('click',()=>{viewport.scrollLeft-=stride;});
    next.addEventListener('click',()=>{viewport.scrollLeft+=stride;});
    let drag=null;
    viewport.addEventListener('pointerdown',e=>{viewport.__arkDragged=false;drag={x:e.clientX,y:e.clientY};});
    viewport.addEventListener('pointerup',e=>{
      if(!drag)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      viewport.__arkDragged=Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy);drag=null;
    });
    viewport.addEventListener('click',e=>{
      if(!viewport.__arkDragged)return;
      viewport.__arkDragged=false;e.preventDefault();e.stopPropagation();
    },true);
    viewport.addEventListener('wheel',e=>{if(e.shiftKey&&e.deltaY){viewport.scrollLeft+=e.deltaY;e.preventDefault();}},{passive:false});
    viewport.addEventListener('scroll',()=>{scrollX=viewport.scrollLeft;schedule();},{passive:true});
    if(win?.ResizeObserver){observer=new win.ResizeObserver(schedule);observer.observe(viewport);}
    else win?.addEventListener?.('resize',schedule);
    disposeOverview=()=>{
      disposed=true;observer?.disconnect();win?.removeEventListener?.('resize',schedule);
      if(frame)win?.cancelAnimationFrame?.(frame);
    };
    refresh(false);
    if (cur?.ok&&cur.mode!=='clone'&&state.enable)box.appendChild(h(doc,'button',{type:'button',text:'为当前存档启用独立世界书',onclick:()=>run(()=>state.enable())}));
    return box;
  }

  function card(actor) {
    const p = resolvePortrait(actor, true);
    const count = actor.form_count ?? new Set((actor.forms || []).map(f => f.id)).size;
    const btn = h(doc, 'button', { class: 'ark-cb-card', type: 'button', 'data-actor': actor.name, 'aria-current': String(selected === actor.name),
      title: actor.name + '（共 ' + count + ' 形态）' }, []);
    if (p.url) {
      const img = h(doc, 'img', { alt: actor.name + ' 立绘', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: p.url }, []);
      img.addEventListener('error', () => {
        if (img.parentNode) img.parentNode.removeChild(img);
        btn.insertBefore(h(doc, 'div', { class: 'ark-cb-ph', text: (actor.name || '?').slice(0, 1) }), btn.firstChild);
        btn.setAttribute('data-portrait', 'missing');
      });
      btn.appendChild(img);
      if (!p.exact) btn.setAttribute('data-portrait', 'approximate');
    } else {
      btn.appendChild(h(doc, 'div', { class: 'ark-cb-ph', text: (actor.name || '?').slice(0, 1) }, []));
      btn.setAttribute('data-portrait', 'missing');
    }
    if(actor.memory_enabled)btn.appendChild(h(doc,'span',{class:'ark-cb-meta'},[
      h(doc,'span',{class:'ark-cb-tag',text:'独立记忆'+(Number.isInteger(actor.memory_count)?' · '+actor.memory_count:'')})
    ]));
    btn.appendChild(h(doc, 'span', { class: 'ark-cb-name', text: actor.name + '（共 ' + count + ' 形态）' }));
    btn.addEventListener('click', () => { selected = actor.name; view = 'actor'; tab = 'forms'; pendingForm = null; message = null; render(); });
    supplement(btn,actor,true,p);
    return btn;
  }

  // ---------- actor page ----------
  function renderActor() {
    const all = characters();
    const actor = all.ok ? all.items.find(a => a.name === selected) : null;
    if (!actor) { view = 'overview'; return renderOverview(); }
    const p = resolvePortrait(actor);
    const box = h(doc, 'div', { class: 'ark-cb ark-cb-actor' }, []);
    box.appendChild(h(doc, 'header', { class: 'ark-cb-top' }, [
      h(doc, 'button', { type: 'button', text: '‹ 返回角色列表', onclick: () => { view = 'overview'; pendingForm = null; message = null; render(); } }),
      h(doc, 'h3', { class: 'ark-cb-title', text: actor.name }),
      h(doc, 'span', { class: 'ark-cb-scope', text: '当前：' + (actor.current_form || actor.default_form || '无形态') }),
      h(doc, 'button', { class: 'ark-cb-x', type: 'button', text: '关闭 ×', 'aria-label': '关闭角色管理', onclick: close })
    ]));
    if (message) box.appendChild(h(doc, 'div', { class: message.kind === 'ok' ? 'ark-cb-ok' : 'ark-cb-error', role: message.kind === 'ok' ? 'status' : 'alert', text: message.text }, []));

    const big = h(doc, 'div', { class: 'ark-cb-big' }, []);
    if (p.url) {
      const img = h(doc, 'img', { alt: actor.name + ' 立绘', decoding: 'async', referrerpolicy: 'no-referrer', src: p.url }, []);
      img.addEventListener('error', () => { if (img.parentNode) img.parentNode.removeChild(img); big.appendChild(h(doc, 'div', { class: 'ark-cb-empty', text: '暂无对应立绘（图片加载失败）' })); });
      big.appendChild(img);
    } else {
      big.appendChild(h(doc, 'div', { class: 'ark-cb-empty', text: '暂无对应立绘' }, []));
    }
    supplement(big,actor,false,p);
    const figure = h(doc, 'div', { class: 'ark-cb-figure' }, [big, h(doc, 'div', { class: 'ark-cb-kv' }, [
      h(doc, 'dt', { text: '当前形态' }), h(doc, 'dd', { text: actor.current_form || '无' }),
      h(doc, 'dt', { text: '默认形态' }), h(doc, 'dd', { text: actor.default_form || '无' }),
      h(doc, 'dt', { text: '保护状态' }), h(doc, 'dd', { text: actor.influence || '普通' })
    ])]);
    if (p.reason === 'variant_not_matched') figure.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '该形态没有精确立绘，显示的是同角色其它时期素材（仅作占位）。' }));

    const pane = h(doc, 'div', { class: 'ark-cb-pane' }, []);
    renderForms(actor, pane);
    box.appendChild(h(doc, 'div', { class: 'ark-cb-actorbody' }, [figure, h(doc, 'div', { class: 'ark-cb-panes' }, [
      h(doc,'h3',{text:'形态切换'}),pane
    ])]));
    if(pendingForm)box.appendChild(renderFormDialog(actor));
    return box;
  }

  function tabBtn(label, id) {
    return h(doc, 'button', { type: 'button', 'aria-selected': String(tab === id), text: label, onclick: () => { tab = id; render(); } });
  }

  function currentFormId(actor) {
    if(actor.current_form_id!=null)return String(actor.current_form_id);
    const form = (actor.forms || []).find(f => f.label === actor.current_form);
    return form ? form.id : null;
  }

  function renderForms(actor, pane) {
    pane.appendChild(h(doc,'div',{class:'ark-cb-note',text:actor.memory_enabled
      ? '基础档案：'+(actor.base_form_label||'创建时的资料')+'。点击其他形态可更换基础档案，沿用本档记忆与好感度。'
      : '点击形态查看操作，确认后才切换并保存到当前聊天。'}));
    for(const form of actor.forms||[]){
      const current=String(form.id)===currentFormId(actor);
      const row=h(doc,'button',{type:'button',class:'ark-cb-form','data-form':form.id,
        'aria-current':String(current),text:form.label+(current?'（当前）':actor.memory_enabled&&String(form.id)===actor.base_form_id?'（当前基础）':''),
        disabled:busy,onclick:()=>{
          if(busy)return;
          try{
            pendingStamp=actor.memory_enabled&&state.replaceIndependentBase
              ? state.memoryDetails?.(actor.memory_id||actor.character_id)?.stamp||actor.memory_stamp : null;
            if(actor.memory_enabled&&state.replaceIndependentBase&&!pendingStamp)throw Error('无法确认当前档案版本，请刷新后重试');
            pendingForm=form.id;message=null;
          }catch(e){pendingForm=null;message={kind:'err',text:e.message};}
          render();
        }});
      pane.appendChild(row);
    }
    if(!(actor.forms||[]).length)pane.appendChild(h(doc,'div',{class:'ark-cb-empty',text:'暂无可用形态。'}));
  }
  function renderFormDialog(actor) {
    const form=(actor.forms||[]).find(f=>f.id===pendingForm);
    const overlay=h(doc,'div',{class:'ark-cb-modal-layer'});
    const cancel=()=>{if(busy)return;pendingForm=null;render();};
    const box=h(doc,'section',{class:'ark-cb-modal',role:'dialog','aria-modal':'true','aria-label':'确认形态操作'});
    box.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}
      if(e.key==='Tab'){
        const items=[...box.querySelectorAll('button:not([disabled])')];
        const index=items.indexOf(doc.activeElement);
        if(items.length&&(index<0||(!e.shiftKey&&index===items.length-1)||(e.shiftKey&&index===0))){
          e.preventDefault();items[e.shiftKey?items.length-1:0].focus();
        }
      }
    });
    box.appendChild(h(doc,'h3',{text:actor.name+' · '+(form?.label||'形态已不存在')}));
    box.appendChild(h(doc,'p',{text:actor.memory_enabled
      ? String(form?.id)===currentFormId(actor)?'这是当前独立记忆条目。请选择一个原始形态作为基础档案。':'确认使用此形态替换基础人物资料？逐条记忆、合并经历和好感度会保留。之前编辑的基础资料可在「存档条目」中撤销恢复。'
      : '是否切换到此形态并保存？也可以以此形态资料创建本聊天的独立记忆。'}));
    if(message?.kind==='err')box.appendChild(h(doc,'div',{class:'ark-cb-error',role:'alert',text:message.text}));
    const actions=h(doc,'div',{class:'ark-cb-actions'});
    if(form&&actor.memory_enabled&&String(form.id)!==currentFormId(actor)&&state.replaceIndependentBase){
      actions.appendChild(h(doc,'button',{type:'button',text:busy?'正在保存…':'更换基础档案并保留记忆',
        disabled:busy||String(form.id)===actor.base_form_id,onclick:()=>run(async()=>{
          await state.replaceIndependentBase(actor.name,form.id,pendingStamp);
          const refreshed=characters(),now=refreshed.ok&&refreshed.items.find(a=>a.name===actor.name);
          if(!now?.memory_enabled||now.base_form_id!==String(form.id))throw Error('基础档案保存后回读不一致');
          pendingForm=null;message={kind:'ok',text:'基础档案已更换为「'+form.label+'」，已有记忆和好感度已保留。'};
        })}));
    }
    if(form&&!actor.memory_enabled){
      actions.appendChild(h(doc,'button',{type:'button',text:busy?'正在保存…':'确认切换并保存',
        disabled:busy||String(form.id)===currentFormId(actor),onclick:()=>applyForm(actor)}));
      if(state.createIndependent)actions.appendChild(h(doc,'button',{type:'button',text:'创建独立记忆并保存',disabled:busy,onclick:()=>run(async()=>{
        const result=await state.createIndependent(actor.name,undefined,form.id);
        if(result?.ok===false)throw Error(result.error||result.reason||'创建失败');
        const refreshed=characters(),now=refreshed.ok&&refreshed.items.find(a=>a.name===actor.name);
        if(!now?.memory_enabled)throw Error('保存后未读取到独立记忆，请重试');
        pendingForm=null;message={kind:'ok',text:'已创建本聊天独立记忆，同名原始形态已关闭。'};
      })}));
    }
    actions.appendChild(h(doc,'button',{type:'button',text:'取消',disabled:busy,onclick:cancel}));
    box.appendChild(actions);overlay.appendChild(box);
    overlay.addEventListener('click',e=>{if(e.target===overlay)cancel();});
    return overlay;
  }

  function applyForm(actor) {
    if (!pendingForm) return;
    const form = (actor.forms || []).find(f => f.id === pendingForm);
    return run(async () => {
      const before = actor.current_form || '（无）';
      const r = await state.selectForm(actor.name, pendingForm);
      if (r && r.ok === false) throw Error(r.error || r.reason || 'switch_failed');
      const after = characters();
      const now = after.ok ? (after.items.find(a => a.name === actor.name) || {}).current_form : null;
      if (!now || now !== (form && form.label)) throw Error('写入后回读不一致：当前仍为 ' + (now || '未知'));
      pendingForm = null;
      message = { kind: 'ok', text: '已切换到「' + now + '」，并回读确认。' };
    });
  }

  function renderCreate() {
    const box=h(doc,'div',{class:'ark-cb',style:'overflow:auto;padding:16px;gap:12px'},[]);
    box.appendChild(h(doc,'h3',{text:'建立聊天专属角色记忆'}));
    if(message)box.appendChild(h(doc,'div',{class:message.kind==='ok'?'ark-cb-ok':'ark-cb-error',text:message.text}));
    const name=h(doc,'input',{placeholder:'角色姓名',value:createDraft.name,'aria-label':'角色姓名'});
    const content=h(doc,'textarea',{placeholder:'已有角色可留空，沿用当前资料；没有条目的角色请填写资料。',rows:10,'aria-label':'角色资料'});
    content.value=createDraft.content;
    name.addEventListener('input',()=>{createDraft.name=name.value;});
    content.addEventListener('input',()=>{createDraft.content=content.value;});
    box.appendChild(name);box.appendChild(content);
    box.appendChild(h(doc,'p',{text:'仅你指定的角色会进入逐轮记忆名单。创建后关闭同名原始条目，纯净基准书不修改。'}));
    box.appendChild(h(doc,'button',{text:'建立独立记忆',disabled:busy,onclick:()=>{
      const actorName=name.value,body=content.value;
      run(async()=>{await state.createIndependent(actorName,body);view='overview';search=actorName;filter='all';scrollX=0;message={kind:'ok',text:'已建立独立记忆。'};});
    }}));
    box.appendChild(h(doc,'button',{text:'返回',onclick:()=>{view='overview';render();}}));
    return box;
  }

  function render() {
    if (!root) return;
    ensureCss(doc);
    if (!inner) {
      inner = h(doc, 'div', { 'data-ark-character-book': '1', style: 'height:100%;min-height:0;display:flex' }, []);
      root.appendChild(inner);
    }
    disposeOverview?.();disposeOverview=null;release(inner);
    while (inner.firstChild) inner.removeChild(inner.firstChild);
    inner.appendChild(view === 'actor' ? renderActor() : view === 'create' ? renderCreate() : renderOverview());
    inner.querySelector('[role=dialog] button:not([disabled])')?.focus();
  }

  return { mount(host) { root = host; render(); return { ok: true }; }, dispose(){disposeOverview?.();disposeOverview=null;root=null;}, render, getSelected: () => selected, getView: () => view };
}

// Mount into a host element. Keeps the previous handle shape used by the entrance hook/tests.
function mountCharacterBookPanel(host, ctx) {
  const context = ctx || {};
  const doc = context.document || (host && host.ownerDocument) || (typeof document !== 'undefined' ? document : null);
  if (!host) return { ok: false, reason: 'no_host', unmount() {} };
  if (!doc) return { ok: false, reason: 'no_document', unmount() {} };
  const state = context.state || null;
  let panel = null, mounted = false;
  if (state) {
    try {
      panel = createCharacterBookPanel({ state, document: doc, data: context.data || null });
      panel.mount(host);
      mounted = true;
    } catch (err) { panel = null; mounted = false; }
  }
  return {
    ok: true, host, ctx: context, mounted, panel,
    unmount() {
      if (!mounted) return { ok: true };
      panel?.dispose();
      try { const win=doc.defaultView;(win?.__ARK_INDEPENDENT_STAGE__||win?.parent?.__ARK_INDEPENDENT_STAGE__)?.releasePortraits(host); } catch (_) {}
      try { if (host) host.textContent = ''; } catch (_) {}
      mounted = false;
      return { ok: true };
    },
    render() { if (panel && typeof panel.render === 'function') panel.render(); },
    getSelected() { return panel && typeof panel.getSelected === 'function' ? panel.getSelected() : null; },
    getView() { return panel && typeof panel.getView === 'function' ? panel.getView() : null; },
    listActions() { return []; },
    isAdapted() { return false; }
  };
}

const api = { createCharacterBookPanel, mountCharacterBookPanel, makePortraitResolver, PANEL_CSS };
if (typeof globalThis !== 'undefined') globalThis.__ARK_UI_CHARACTERBOOKPANEL__ = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
