// SillyTavern extension entry: management panel + Chat Lore host bridge.
// Core logic lives in core/*.js (Node-testable). This file only talks to the host.
(function (root) {
  'use strict';

  // Multiple loader paths must share one initialization and CHAT_CHANGED listener.
  if (root.__ARK_COPY_WORLDBOOK_READY__) return;

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('failed_to_load ' + url));
      document.head.appendChild(s);
    });
  }

  function extensionBase() {
    try {
      const scripts = document.getElementsByTagName('script');
      for (let i = scripts.length - 1; i >= 0; i--) {
        const src = scripts[i].src || '';
        if (src.includes('arknights-copy-worldbook')) return src.replace(/\/[^/]*$/, '/');
      }
    } catch (_) {}
    return '/scripts/extensions/third-party/arknights-copy-worldbook/';
  }

  function getContext() {
    try {
      if (root.SillyTavern && typeof root.SillyTavern.getContext === 'function') return root.SillyTavern.getContext();
    } catch (_) {}
    return root;
  }

  async function start() {
    if (!root.__ARK_COPY_WORLDBOOK_FACTORY__ || !root.__ARK_CWB_NATIVE_HOST__ || !root.__ARK_CWB_MANAGER__) {
      try { await loadScript(extensionBase() + 'core.bundle.js?v=1.0.19'); } catch (e) { console.warn('[ARK_CWB] bundle load failed', e); return; }
    }
    if (root.__ARK_CWB_PANEL__ == null) {
      try { await loadScript(extensionBase() + 'ui/panel.js'); } catch (_) {}
    }
    const factory = root.__ARK_COPY_WORLDBOOK_FACTORY__;
    if (!factory) return;
    root.__ARK_CWB_BASE__ = extensionBase();
    const host = root.__ARK_CWB_NATIVE_HOST__.createNativeHost(root);
    const plugin = factory.createCopyWorldbookPlugin(host);
    plugin.manager = root.__ARK_CWB_MANAGER__.createManager(plugin, host);
    root.__ARK_COPY_WORLDBOOK__ = plugin;
    plugin.memoryCompressionApi={backend:true,automatic:false};
    async function prepareCurrent() {
      const chat = host.chatId(); if (!chat) return;
      if (host.identity().context.groupId) return;
      await plugin.manager.openCurrent(chat);
    }
    try {
      const ctx = getContext(), es = ctx.eventSource, types = ctx.eventTypes || ctx.event_types;
      if (es && types?.WORLDINFO_ENTRIES_LOADED && typeof es.on==='function') {
        const listen=typeof es.makeFirst==='function' ? es.makeFirst.bind(es) : es.on.bind(es);
        listen(types.WORLDINFO_ENTRIES_LOADED, async lores=>{
          const id=host.identity();
          if(!id.chat || id.context.groupId != null)return;
          if(!host.isReady(id.chat)){
            try{await prepareCurrent();}catch(_){return;}
          }
          if(host.isCurrent(id))host.projectSnapshot(id.chat,lores);
        });
      }
      if (es && types && types.CHAT_CHANGED && typeof es.on === 'function') {
        es.on(types.CHAT_CHANGED, () => {
          return prepareCurrent().catch(e => console.warn('[ARK_CWB] chat prepare failed', e.message));
        });
      }
    } catch (_) {}
    try { await prepareCurrent(); } catch (e) { console.warn('[ARK_CWB] waiting for a supported chat', e.message); }
    console.info('[ARK_CWB] 稀疏克隆世界书插件已就绪');
    return plugin;
  }

  if (document.readyState === 'loading') root.__ARK_COPY_WORLDBOOK_READY__ = new Promise(resolve => document.addEventListener('DOMContentLoaded', () => resolve(start()), { once: true }));
  else root.__ARK_COPY_WORLDBOOK_READY__ = start();
  root.__ARK_COPY_WORLDBOOK_READY__ = root.__ARK_COPY_WORLDBOOK_READY__.then(plugin => {
    if (!plugin) root.__ARK_COPY_WORLDBOOK_READY__ = null;
    return plugin;
  }, error => {
    root.__ARK_COPY_WORLDBOOK_READY__ = null;
    throw error;
  });
})(typeof window !== 'undefined' ? window : globalThis);
