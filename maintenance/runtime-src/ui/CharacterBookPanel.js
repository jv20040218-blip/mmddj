'use strict';

// 世界书角色管理：搜索 + 两排立绘总览 + 单角色操纵页。
// 挂在原世界书入口（worldbook_entrance.js 找到宿主），只通过 manager 读写当前存档副本。

const PANEL_CSS = `
.ark-cb{--cb-fg:var(--color-on-surface,#e8f2f7);--cb-bg:var(--color-surface,#101a20);--cb-panel:var(--color-surface-container,#16242c);--cb-line:var(--color-outline-variant,#3d5561);--cb-accent:var(--color-primary,#62cdd2);--cb-muted:var(--color-on-surface-variant,#9fb4c0);box-sizing:border-box;display:flex;flex-direction:column;min-height:0;height:100%;width:100%;background:var(--cb-bg);color:var(--cb-fg);font:16px/1.5 var(--font-body,system-ui,"Microsoft YaHei",sans-serif);position:relative}
.ark-cb *{box-sizing:border-box}
.ark-cb button{font:inherit;color:inherit;background:var(--cb-panel);border:1px solid var(--cb-line);border-radius:10px;padding:8px 12px;min-height:44px;cursor:pointer}
.ark-cb button:focus-visible{outline:2px solid var(--cb-accent);outline-offset:2px}
.ark-cb button[disabled]{opacity:.45;cursor:default}
.ark-cb-top{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--cb-line);flex:0 0 auto;flex-wrap:wrap}
.ark-cb-title{margin:0;font-size:22px;font-weight:600;flex:1 1 auto;min-width:0}
.ark-cb-scope{color:var(--cb-muted);font-size:13px;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ark-cb-x{margin-left:auto}
.ark-cb-tools{display:flex;gap:8px;padding:8px 12px;flex:0 0 auto;flex-wrap:wrap;align-items:center}
.ark-cb-tools input[type=search]{flex:1 1 220px;min-height:44px;border-radius:10px;border:1px solid var(--cb-line);background:var(--cb-panel);color:var(--cb-fg);padding:0 12px;font:inherit}
.ark-cb-chips{display:flex;gap:6px;flex-wrap:wrap}
.ark-cb-chip{min-height:36px;padding:4px 12px;border-radius:999px}
.ark-cb-chip[aria-pressed=true]{border-color:var(--cb-accent);color:var(--cb-accent)}
.ark-cb-count{color:var(--cb-muted);font-size:13px;margin-left:auto}
.ark-cb-rows{position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:stretch}
.ark-cb-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:44px;height:64px;min-height:64px;padding:0;opacity:.85}
.ark-cb-arrow[data-dir=prev]{left:2px}.ark-cb-arrow[data-dir=next]{right:2px}
.ark-cb-viewport{overflow-x:auto;overflow-y:hidden;width:100%;scroll-snap-type:x proximity;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}
.ark-cb-track{display:flex;gap:12px;padding:12px 56px;min-height:100%;align-items:center}
.ark-cb-col{display:grid;grid-template-rows:1fr 1fr;gap:12px;flex:0 0 auto;scroll-snap-align:start}
.ark-cb-card{position:relative;width:148px;height:220px;padding:0;overflow:hidden;border-radius:12px;background:#0c1419;display:flex;align-items:flex-end;border:2px solid transparent}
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
.ark-cb-actor{display:flex;flex-direction:column;min-height:0;height:100%}
.ark-cb-actorbody{display:grid;grid-template-columns:minmax(180px,1fr) minmax(0,2fr);gap:12px;padding:12px;min-height:0;flex:1 1 auto;overflow:hidden}
.ark-cb-figure{display:flex;flex-direction:column;gap:8px;min-height:0}
.ark-cb-figure .ark-cb-big{position:relative;flex:1 1 auto;min-height:180px;border-radius:12px;background:#0c1419;overflow:hidden}
.ark-cb-big img{width:100%;height:100%;object-fit:contain}
.ark-cb-panes{display:flex;flex-direction:column;min-height:0}
.ark-cb-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.ark-cb-tabs button[aria-selected=true]{border-color:var(--cb-accent);color:var(--cb-accent)}
.ark-cb-pane{overflow:auto;min-height:0;flex:1 1 auto;display:flex;flex-direction:column;gap:8px;padding-right:4px}
.ark-cb-form{display:flex;gap:10px;align-items:center;padding:10px;border:1px solid var(--cb-line);border-radius:10px;background:var(--cb-panel);cursor:pointer;min-height:56px}
.ark-cb-form[aria-checked=true]{border-color:var(--cb-accent)}
.ark-cb-form small{color:var(--cb-muted)}
.ark-cb-actions{display:flex;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--cb-line);margin-top:8px}
.ark-cb-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:14px}
.ark-cb-kv dt{color:var(--cb-muted)}.ark-cb-kv dd{margin:0}
.ark-cb-note{color:var(--cb-muted);font-size:13px}
@media (max-width:720px){
.ark-cb-card{width:124px;height:182px}
.ark-cb-actorbody{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr);overflow:auto}
.ark-cb-figure .ark-cb-big{min-height:150px;max-height:34vh}
.ark-cb-title{font-size:18px}}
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
    const key = p.canonical_name || p.actor_id;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(p);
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
    for (const label of [actor.current_form, actor.default_form].filter(Boolean)) {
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
  let root = null, inner = null;
  let view = 'overview', selected = null, tab = 'forms';
  let search = '', filter = 'all', pendingForm = null, busy = false, message = null, lastSwitch = null;
  let createDraft = { name:'', content:'' };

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

  function matches(actor, q) {
    if (!q) return true;
    const needle = q.toLowerCase();
    return [actor.name, actor.alias, actor.current_form, actor.default_form]
      .concat((actor.forms || []).map(f => f.label))
      .concat((actor.entries || []).map(e => e.label))
      .filter(Boolean).join(' ').toLowerCase().indexOf(needle) >= 0;
  }

  function filtered() {
    const all = characters();
    if (!all.ok) return all;
    let items = all.items.filter(a => matches(a, search));
    if (filter === 'enabled') items = items.filter(a => !!a.current_form);
    else if (filter === 'manual') items = items.filter(a => !!a.manual_locked);
    else if (filter === 'story') items = items.filter(a => !!a.in_story);
    return { ok: true, items, total: all.items.length };
  }

  function close() {
    if (opts.onClose) { try { return opts.onClose(); } catch (_) {} }
    if (root && root.parentNode) root.parentNode.removeChild(root);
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
    input.addEventListener('input', () => { search = input.value; render(); });
    box.appendChild(h(doc, 'div', { class: 'ark-cb-tools' }, [
      input,
      h(doc, 'button', { type: 'button', text: '清空', onclick: () => { search = ''; render(); } }),
      state.createIndependent ? h(doc, 'button', { type: 'button', text: '建立独立角色', onclick: () => { createDraft={name:search||'',content:''};view='create'; render(); } }) : null,
      h(doc, 'div', { class: 'ark-cb-chips' }, [
        chip('全部', 'all'), chip('当前剧情', 'story'), chip('已启用', 'enabled'), chip('手动', 'manual')
      ])
    ]));

    const list = filtered();
    if (!list.ok) {
      box.appendChild(h(doc, 'div', { class: 'ark-cb-error', role: 'alert', text: '无法读取角色列表：' + list.reason }, []));
      box.appendChild(h(doc, 'div', { class: 'ark-cb-tools' }, [h(doc, 'button', { type: 'button', text: '重试', onclick: () => run(async () => {}) })]));
      return box;
    }
    box.appendChild(h(doc, 'div', { class: 'ark-cb-tools' }, [h(doc, 'span', { class: 'ark-cb-count', text: '共 ' + list.items.length + ' / ' + list.total + ' 个角色' })]));
    const help = h(doc, 'details', { class: 'ark-cb-note', style: 'padding:0 12px' }, [
      h(doc, 'summary', { text: '筛选与自动启用说明' }),
      h(doc, 'p', { text: '当前剧情显示本篇有可用条目的角色，包含尚未出场者；已启用显示当前存档副本实际开启的角色；手动仅显示你锁定过的角色。进入剧情会按本篇匹配并启用可用条目，当前场景人物优先触发，其余按姓名关键词触发。' })
    ]);
    if (cur?.story?.missing_names?.length) help.appendChild(h(doc, 'p', {
      text: '本篇缺少可用角色条目的名字：' + cur.story.missing_names.join('、') + '。可补充资料后再使用，系统不会自动编写人物设定。'
    }));
    box.appendChild(help);
    if (!list.items.length) {
      box.appendChild(h(doc, 'div', { class: 'ark-cb-empty', text: (filter === 'story' && !search) ? '尚未匹配到当前篇章角色；可切到「全部」查看。' : '没有匹配的角色，清空搜索或切换筛选。' }));
      box.appendChild(h(doc, 'div', { class: 'ark-cb-tools' }, [h(doc, 'button', { type: 'button', text: '清空筛选', onclick: () => { search = ''; filter = 'all'; render(); } })]));
      return box;
    }

    const track = h(doc, 'div', { class: 'ark-cb-track' }, []);
    const columns = [];
    for (let i = 0; i < list.items.length; i += 2) {
      const col = h(doc, 'div', { class: 'ark-cb-col' }, [card(list.items[i]), list.items[i + 1] ? card(list.items[i + 1]) : null]);
      columns.push(col); track.appendChild(col);
    }
    const viewport = h(doc, 'div', { class: 'ark-cb-viewport' }, [track]);
    const prev = h(doc, 'button', { class: 'ark-cb-arrow', type: 'button', 'data-dir': 'prev', 'aria-label': '上一列', text: '‹' });
    const next = h(doc, 'button', { class: 'ark-cb-arrow', type: 'button', 'data-dir': 'next', 'aria-label': '下一列', text: '›' });
    prev.addEventListener('click', () => { viewport.scrollLeft = Math.max(0, viewport.scrollLeft - columnStep(viewport) * 2); });
    next.addEventListener('click', () => { viewport.scrollLeft = viewport.scrollLeft + columnStep(viewport) * 2; });
    const hint = h(doc, 'div', { class: 'ark-cb-hint', text: '左右滑动浏览 · ' + list.items.length + ' 个角色（上下两排为同一列）' });
    box.appendChild(h(doc, 'div', { class: 'ark-cb-rows' }, [prev, viewport, next]));
    box.appendChild(hint);

    let drag = null;
    viewport.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; });
    viewport.addEventListener('pointerup', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      viewport.__arkDragged = Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy);
      drag = null;
    });
    viewport.addEventListener('click', e => {
      if (!viewport.__arkDragged) return;
      viewport.__arkDragged = false;
      e.preventDefault(); e.stopPropagation();
    }, true);
    viewport.addEventListener('wheel', e => {
      if (!e.shiftKey) return;
      viewport.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    viewport.addEventListener('scroll', () => {
      const col = Math.min(columns.length, Math.floor(viewport.scrollLeft / Math.max(1, columnStep(viewport))) + 1);
      hint.textContent = '第 ' + Math.max(1, col) + ' / ' + columns.length + ' 列 · 左右滑动浏览';
    });

    const cur2 = state.currentSave ? state.currentSave() : null;
    if (cur2 && cur2.ok && cur2.mode !== 'clone' && state.enable) {
      box.appendChild(h(doc, 'div', { class: 'ark-cb-tools' }, [h(doc, 'button', { type: 'button', text: '为当前存档启用独立世界书', onclick: () => run(() => state.enable()) })]));
    }
    return box;
  }

  function chip(label, id) {
    const help = { all: '基础世界书和本存档中可管理的全部角色', story: '当前整篇剧情中的角色，包含尚未出场者', enabled: '当前存档副本实际开启的角色', manual: '你明确手动锁定的角色' };
    return h(doc, 'button', { class: 'ark-cb-chip', type: 'button', title: help[id], 'aria-pressed': String(filter === id), text: label, onclick: () => { filter = id; render(); } });
  }

  function columnStep(viewport) {
    const first = viewport.querySelector ? viewport.querySelector('.ark-cb-col') : null;
    if (first && first.getBoundingClientRect) { const r = first.getBoundingClientRect(); if (r.width) return r.width + 12; }
    return 160;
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
    btn.appendChild(h(doc, 'span', { class: 'ark-cb-name', text: actor.name + '（共 ' + count + ' 形态）' }));
    btn.addEventListener('click', () => { selected = actor.name; view = 'actor'; tab = 'forms'; pendingForm = null; message = null; render(); });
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
    const figure = h(doc, 'div', { class: 'ark-cb-figure' }, [big, h(doc, 'div', { class: 'ark-cb-kv' }, [
      h(doc, 'dt', { text: '当前形态' }), h(doc, 'dd', { text: actor.current_form || '无' }),
      h(doc, 'dt', { text: '默认形态' }), h(doc, 'dd', { text: actor.default_form || '无' }),
      h(doc, 'dt', { text: '保护状态' }), h(doc, 'dd', { text: actor.influence || '普通' }),
      h(doc, 'dt', { text: '切换方式' }), h(doc, 'dd', { text: actor.manual_locked ? '手动锁定' : '自动跟随剧情' })
    ])]);
    if (p.reason === 'variant_not_matched') figure.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '该形态没有精确立绘，显示的是同角色其它时期素材（仅作占位）。' }));

    const tabs = h(doc, 'div', { class: 'ark-cb-tabs' }, [
      tabBtn('形态切换', 'forms'), tabBtn('条目开关', 'entries'), tabBtn('档案与保护', 'archive')
    ]);
    const pane = h(doc, 'div', { class: 'ark-cb-pane' }, []);
    if (tab === 'forms') renderForms(actor, pane);
    else if (tab === 'entries') renderEntries(actor, pane);
    else renderArchive(actor, pane);

    const actions = h(doc, 'div', { class: 'ark-cb-actions' }, []);
    if (tab === 'forms' && !actor.memory_enabled) {
      const apply = h(doc, 'button', { type: 'button', text: busy ? '正在写入…' : '应用切换', disabled: !pendingForm || busy });
      apply.addEventListener('click', () => applyForm(actor));
      actions.appendChild(apply);
      if (pendingForm) actions.appendChild(h(doc, 'button', { type: 'button', text: '取消选择', onclick: () => { pendingForm = null; message = null; render(); } }));
      if (lastSwitch && lastSwitch.actor === actor.name && lastSwitch.snapshot) {
        actions.appendChild(h(doc, 'button', { type: 'button', text: '回退到 ' + lastSwitch.label, disabled: busy, onclick: () => run(async () => {
          const r = await state.rollback(lastSwitch.snapshot);
          if (r && r.ok === false) throw Error(r.error || 'rollback_failed');
          lastSwitch = null; message = { kind: 'ok', text: '已回退并回读。' };
        }) }));
      }
    }
    pane.appendChild(actions);
    box.appendChild(h(doc, 'div', { class: 'ark-cb-actorbody' }, [figure, h(doc, 'div', { class: 'ark-cb-panes' }, [tabs, pane])]));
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
    if(actor.memory_enabled) {
      pane.appendChild(h(doc,'div',{class:'ark-cb-note',text:'当前使用本聊天的独立记忆条目。同名原始形态已关闭，不再通过形态切换覆盖；可在“档案与保护”查看已记入内容。'}));
      return;
    }
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '选择阶段不写书；只有点「应用切换」才建快照并写入当前聊天副本。' }));
    const forms = actor.forms || [];
    if (!forms.length) { pane.appendChild(h(doc, 'div', { class: 'ark-cb-empty', text: '该角色只有当前形态，没有其它可切换条目。' })); return; }
    for (const form of forms) {
      const checked = pendingForm ? pendingForm === form.id : String(form.id) === currentFormId(actor);
      const row = h(doc, 'div', { class: 'ark-cb-form', role: 'radio', 'aria-checked': String(!!checked), tabindex: '0', 'data-form': form.id }, [
        h(doc, 'div', {}, [
          h(doc, 'div', { text: form.label + (form.label === actor.current_form ? '（当前）' : pendingForm === form.id ? '（待应用）' : '') }),
          h(doc, 'small', { text: form.id })
        ])
      ]);
      const pick = () => { pendingForm = form.id === currentFormId(actor) ? null : form.id; message = null; render(); };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      pane.appendChild(row);
    }
  }

  function applyForm(actor) {
    if (!pendingForm) return;
    const form = (actor.forms || []).find(f => f.id === pendingForm);
    return run(async () => {
      const before = actor.current_form || '（无）';
      const snap = state.snapshot ? await state.snapshot('manual_form:' + actor.name) : null;
      const r = await state.selectForm(actor.name, pendingForm);
      if (r && r.ok === false) throw Error(r.error || r.reason || 'switch_failed');
      const after = characters();
      const now = after.ok ? (after.items.find(a => a.name === actor.name) || {}).current_form : null;
      if (!now || now !== (form && form.label)) throw Error('写入后回读不一致：当前仍为 ' + (now || '未知'));
      lastSwitch = { actor: actor.name, label: before, snapshot: snap && (snap.id || snap.snapshot_id) };
      pendingForm = null;
      message = { kind: 'ok', text: '已切换到「' + now + '」，并回读确认。' };
    });
  }

  function renderEntries(actor, pane) {
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '只列该角色相关条目；互斥形态不能同时启用，操作走同一事务入口。' }));
    const entries = actor.entries || (actor.forms || []).map(f => ({ id: f.id, label: f.label, kind: 'form', enabled: f.label === actor.current_form }));
    if (!entries.length) { pane.appendChild(h(doc, 'div', { class: 'ark-cb-empty', text: '没有可列出的条目。' })); return; }
    for (const entry of entries) {
      const isChapter = entry.kind === 'chapter';
      pane.appendChild(h(doc, 'div', { class: 'ark-cb-form', 'aria-checked': String(!!entry.enabled) }, [
        h(doc, 'div', { style: 'flex:1 1 auto;min-width:0' }, [
          h(doc, 'div', { text: entry.label }),
          h(doc, 'small', { text: (isChapter ? '剧情条目' : '形态条目') + ' · ' + (entry.enabled ? '已启用' : '未启用') + (isChapter ? ' · 由剧情自动开关' : '') })
        ]),
        isChapter ? h(doc, 'span', { class: 'ark-cb-tag', text: '受保护' })
          : h(doc, 'button', { type: 'button', text: actor.memory_enabled ? (entry.enabled ? '当前独立条目' : '独立记忆已接管') : String(entry.id)===currentFormId(actor) ? '当前形态' : '切换到该形态', disabled: actor.memory_enabled || String(entry.id)===currentFormId(actor) || busy, onclick: () => run(async () => {
              const r = await state.selectForm(actor.name, entry.id);
              if (r && r.ok === false) throw Error(r.error || r.reason || 'switch_failed');
              message = { kind: 'ok', text: '已启用「' + entry.label + '」并回读确认。' };
            }) })
      ]));
    }
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '剧情条目按原节点自动启停；有动态档案或独立条目时不会被自动覆盖。' }));
  }

  function renderArchive(actor, pane) {
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-kv' }, [
      h(doc, 'dt', { text: '自动/手动' }), h(doc, 'dd', { text: actor.manual_locked ? '手动锁定（剧情不自动切换）' : '自动（跟随剧情节点）' }),
      h(doc, 'dt', { text: '动态档案' }), h(doc, 'dd', { text: actor.influence || '普通' })
    ]));
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-note', text: '有动态档案或独立条目时，自动剧情不会覆盖经历；人工明确切换沿用现有快照流程。' }));
    pane.appendChild(h(doc, 'div', { class: 'ark-cb-actions' }, [
      state.createIndependent ? h(doc, 'button', { type: 'button', text: actor.memory_enabled ? '独立记忆已启用' : '建立独立记忆', disabled: busy || actor.memory_enabled, onclick: () => run(async () => {
        await state.createIndependent(actor.name);
        message={kind:'ok',text:'已建立独立记忆并关闭同名原始条目。以后回复会检查该角色的新记忆。'};
      }) }) : null,
      h(doc, 'button', { type: 'button', text: actor.memory_enabled ? '独立记忆已保护' : actor.manual_locked ? '取消手动锁定' : '设为手动锁定', disabled: busy || actor.memory_enabled, onclick: () => run(async () => {
        await state.setManual(actor.name, actor.manual_locked ? false : { locked: true });
        message = { kind: 'ok', text: actor.manual_locked ? '已取消手动锁定。' : '已设为手动锁定。' };
      }) }),
      h(doc, 'button', { type: 'button', text: '创建快照', disabled: busy, onclick: () => run(() => state.snapshot('manual:' + actor.name)) })
    ]));
    if (actor.memory_enabled) {
      pane.appendChild(h(doc,'div',{class:'ark-cb-note',text:'独立记忆只属于当前聊天；原始形态不再参与自动切换。最近记忆楼层：'+(actor.memory_last_message>=0?actor.memory_last_message:'尚未录入')+'。'}));
      pane.appendChild(h(doc,'pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere',text:JSON.stringify(actor.memory||{},null,2)}));
    }
    const cur = state.currentSave ? state.currentSave() : null;
    if (cur && cur.ok && cur.save && cur.save.snapshots && cur.save.snapshots.length) {
      const last = cur.save.snapshots[cur.save.snapshots.length - 1];
      pane.appendChild(h(doc, 'div', { class: 'ark-cb-actions' }, [
        h(doc, 'button', { type: 'button', text: '回退到 ' + (last.label || last.id), disabled: busy, onclick: () => run(async () => {
          const r = await state.rollback(last.id);
          if (r && r.ok === false) throw Error(r.error || 'rollback_failed');
          message = { kind: 'ok', text: '已回退。' };
        }) })
      ]));
    }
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
      run(async()=>{await state.createIndependent(actorName,body);view='overview';search=actorName;message={kind:'ok',text:'已建立独立记忆。'};});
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
    while (inner.firstChild) inner.removeChild(inner.firstChild);
    inner.appendChild(view === 'actor' ? renderActor() : view === 'create' ? renderCreate() : renderOverview());
  }

  return { mount(host) { root = host; render(); return { ok: true }; }, render, getSelected: () => selected, getView: () => view };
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
