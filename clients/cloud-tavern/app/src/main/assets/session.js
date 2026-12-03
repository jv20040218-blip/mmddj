(function () {
  if (window.__ytSession) return;

  var TOKEN = window.__ytRestoreToken || '';
  var state = {
    ctx: null,
    bound: false,
    restoreRun: 0,
    restoredForKey: '',
    userTouchedAt: 0,
    applyingDraft: false,
    programmaticUntil: 0,
    pending: null,
    flushTimer: 0,
    touchTimer: 0,
    lastKey: '',
    lastToastKey: '',
    lastPos: null,
    lastPosKey: '',
    lastSig: '',
    saving: null,
    backlog: [],
    saveSequence: 0,
    log: []
  };

  function dlog(name, data) {
    try {
      state.log.push({ t: Date.now() % 1000000, n: name, d: data });
      if (state.log.length > 80) state.log.shift();
    } catch (e) {}
  }

  function bridge() {
    try { return window.YtRestore || null; } catch (e) { return null; }
  }

  function api() {
    try {
      if (window.SillyTavern && typeof window.SillyTavern.getContext === 'function') {
        return window.SillyTavern.getContext();
      }
    } catch (e) {}
    return null;
  }

  function chatEl() {
    try { return document.getElementById('chat'); } catch (e) { return null; }
  }

  function taEl() {
    try { return document.getElementById('send_textarea'); } catch (e) { return null; }
  }

  function hashText(text) {
    var s = String(text == null ? '' : text);
    if (s.length > 4000) s = s.slice(0, 4000);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h.toString(16) + '-' + String(text == null ? '' : text).length;
  }

  function diagSend(type, data) {
    try {
      var b = window.YtDiag;
      if (b && typeof b.post === 'function') {
        data.type = type;
        data.t = Date.now();
        b.post(JSON.stringify(data));
      }
    } catch (e) {}
  }

  function storyMeta() {
    var out = { dataVersion: '', routeId: '', sceneId: '' };
    try {
      var ext = window.__ARK_STORY_EXTENSION__;
      if (ext) {
        if (ext.manifest && ext.manifest.data_version) out.dataVersion = String(ext.manifest.data_version).slice(0, 40);
        else if (ext.version) out.dataVersion = String(ext.version).slice(0, 40);
      }
    } catch (e) {}
    try {
      var c = api();
      var md = c && c.chatMetadata;
      var v = md && md.variables && md.variables.ark_story_v2;
      if (v) {
        var ar = (v.state && v.state.active_route) || v.active_route;
        if (ar && typeof ar === 'object') {
          out.routeId = String(ar.route_id || ar.id || '').slice(0, 80);
          out.sceneId = String(ar.scene_id || '').slice(0, 80);
        }
        if (!out.routeId && v.route_progress && typeof v.route_progress === 'object') {
          var ks = Object.keys(v.route_progress);
          if (ks.length === 1) out.routeId = String(ks[0]).slice(0, 80);
        }
        if (!out.sceneId && out.routeId && v.route_progress && v.route_progress[out.routeId]) {
          var rp = v.route_progress[out.routeId];
          if (rp && rp.scene_id) out.sceneId = String(rp.scene_id).slice(0, 80);
        }
      }
    } catch (e) {}
    return out;
  }

  function identity() {
    var c = api();
    if (!c) return null;
    var chatId = '';
    try {
      chatId = c.chatId || (typeof c.getCurrentChatId === 'function' ? c.getCurrentChatId() : '') || '';
    } catch (e) {}
    chatId = String(chatId || '');
    if (!chatId) return null;
    var characterId = c.characterId == null ? '' : String(c.characterId);
    var groupId = c.groupId == null ? '' : String(c.groupId);
    var charName = '';
    var legacyCharacterId = characterId;
    try {
      var list = c.characters;
      var idx = parseInt(characterId, 10);
      if (list && !isNaN(idx) && list[idx]) {
        charName = String(list[idx].name || '');
        characterId = String(list[idx].avatar || characterId);
      }
    } catch (e) {}
    return {
      host: location.host,
      characterId: characterId,
      legacyCharacterId: legacyCharacterId,
      groupId: groupId,
      chatId: chatId,
      charName: charName.slice(0, 60)
    };
  }

  function idKey(id) {
    return id ? [id.host, id.characterId, id.groupId, id.chatId].join('|') : '';
  }

  function readPosition() {
    var el = chatEl();
    if (!el) return null;
    var c = api();
    var mes = el.querySelectorAll('.mes[mesid]');
    var rect = el.getBoundingClientRect();
    var atBottom = (el.scrollHeight - el.scrollTop - el.clientHeight) < 24;
    var target = null;
    var offset = 0;
    var lo = 0;
    var hi = mes.length - 1;
    var found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var mr = mes[mid].getBoundingClientRect();
      if (mr.bottom > rect.top + 2) {
        found = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (found >= 0) {
      target = mes[found];
      offset = rect.top - target.getBoundingClientRect().top;
    } else if (mes.length) {
      target = mes[mes.length - 1];
      offset = rect.top - target.getBoundingClientRect().top;
    }
    var mesid = target ? parseInt(target.getAttribute('mesid'), 10) : -1;
    if (isNaN(mesid)) mesid = -1;
    var msg = null;
    if (c && Array.isArray(c.chat) && mesid >= 0 && mesid < c.chat.length) msg = c.chat[mesid];
    var text = '';
    if (msg && typeof msg.mes === 'string') text = msg.mes;
    else if (target) {
      var t = target.querySelector('.mes_text');
      text = t ? String(t.textContent || '') : '';
    }
    var swipe = 0;
    if (msg && typeof msg.swipe_id === 'number') swipe = msg.swipe_id;
    var pos = {
      mesid: mesid,
      hash: hashText(text),
      swipe: swipe,
      offset: Math.round(offset),
      atBottom: atBottom,
      msgCount: c && Array.isArray(c.chat) ? c.chat.length : mes.length
    };
    state.lastPos = pos;
    try { state.lastPosKey = idKey(identity()); } catch (e) {}
    return pos;
  }

  function buildRecord(id, pos, draft) {
    if (!id || !pos) return null;
    // Preserve the complete draft; the native writer reports any storage failure.
    var meta = storyMeta();
    return {
      v: 2,
      dataVersion: meta.dataVersion,
      routeId: meta.routeId,
      sceneId: meta.sceneId,
      host: id.host,
      characterId: id.characterId,
      groupId: id.groupId,
      chatId: id.chatId,
      charName: id.charName,
      mesid: pos.mesid,
      hash: pos.hash,
      swipe: pos.swipe,
      offset: pos.offset,
      atBottom: pos.atBottom,
      msgCount: pos.msgCount,
      draft: draft,
      ts: Date.now()
    };
  }

  function snapshot() {
    var id = identity();
    if (!id) return null;
    var pos = readPosition();
    if (!pos) return null;
    var ta = taEl();
    var draft = ta && typeof ta.value === 'string' ? ta.value : '';
    return buildRecord(id, pos, draft);
  }

  function queueDraft() {
    if (!canSave()) return;
    var id = identity();
    if (!id) return;
    var key = idKey(id);
    var pos = state.lastPos;
    if (!pos || state.lastPosKey !== key) pos = readPosition();
    if (!pos) return;
    var ta = taEl();
    var draft = ta && typeof ta.value === 'string' ? ta.value : '';
    var rec = buildRecord(id, pos, draft);
    if (!rec) return;
    dlog('draft', [rec.draft.length]);
    setPending(rec, 600);
  }

  function currentKey() {
    return idKey(identity());
  }

  function canSave() {
    var key = currentKey();
    return !!key && state.restoredForKey === key;
  }

  function flush() {
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = 0;
    }
    if (state.saving) return;
    var rec = state.backlog.shift();
    if (!rec) { rec = state.pending; state.pending = null; }
    if (!rec) return;
    rec.requestId = Date.now() + '-' + (++state.saveSequence) + '-' + Math.random();
    state.saving = rec;
    try {
      var b = bridge();
      if (!b || typeof b.save !== 'function') throw new Error('bridge_missing');
      b.save(TOKEN, JSON.stringify(rec));
    } catch (e) { saveResult(rec.requestId, false); }
  }

  function saveResult(id, saved) {
    var rec = state.saving;
    if (!rec || rec.requestId !== id) return;
    state.saving = null;
    if (!saved) {
      state.lastSig = '';
      // Retry the saved target, never rebuild it from a newly selected chat.
      state.backlog.unshift(rec);
      state.flushTimer = setTimeout(flush, 3000);
      return;
    }
    if (state.pending || state.backlog.length) flush();
  }

  function setPending(rec, delay) {
    if (!rec) return;
    var sig = [
      rec.host, rec.characterId, rec.groupId, rec.chatId, rec.mesid, rec.offset, rec.atBottom ? 1 : 0,
      rec.draft ? rec.draft.length : 0, rec.draft ? hashText(rec.draft) : ''
    ].join('/');
    if (sig === state.lastSig) return;
    state.lastSig = sig;
    state.pending = rec;
    if (state.flushTimer) clearTimeout(state.flushTimer);
    state.flushTimer = setTimeout(flush, delay);
  }

  function touch(saveNow) {
    if (!canSave()) return;
    var rec = snapshot();
    if (!rec) return;
    dlog('save', [rec.mesid, rec.atBottom, rec.offset, rec.draft ? rec.draft.length : 0]);
    setPending(rec, saveNow ? 0 : 600);
    if (saveNow) flush();
  }

  function touchThrottled() {
    if (state.touchTimer) return;
    state.touchTimer = setTimeout(function () {
      state.touchTimer = 0;
      touch(false);
    }, 350);
  }

  function markUserTouch() {
    state.userTouchedAt = Date.now();
    state.restoreRun++;
    dlog('touch');
  }

  function loadRecord(id) {
    try {
      var b = bridge();
      if (!b || typeof b.load !== 'function') return null;
      var raw = b.load(TOKEN, id.host, id.characterId, id.groupId, id.chatId);
      if (!raw && id.legacyCharacterId !== id.characterId) {
        raw = b.load(TOKEN, id.host, id.legacyCharacterId, id.groupId, id.chatId);
      }
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || rec.chatId !== id.chatId) return null;
      return rec;
    } catch (e) {
      return null;
    }
  }

  function toast(msg) {
    try {
      var b = bridge();
      if (b && typeof b.toast === 'function') b.toast(TOKEN, msg);
    } catch (e) {}
  }

  function findTarget(el, rec) {
    var exact = null;
    try { exact = el.querySelector('.mes[mesid="' + parseInt(rec.mesid, 10) + '"]'); } catch (e) {}
    if (exact) {
      var c = api();
      var msg = c && Array.isArray(c.chat) ? c.chat[rec.mesid] : null;
      var text = msg && typeof msg.mes === 'string' ? msg.mes : '';
      if (!text) {
        var t = exact.querySelector('.mes_text');
        text = t ? String(t.textContent || '') : '';
      }
      if (!text || hashText(text) === rec.hash) return { el: exact, exact: true };
    }
    var mes = el.querySelectorAll('.mes[mesid]');
    var best = null;
    var bestDist = 1e9;
    var c2 = api();
    for (var i = 0; i < mes.length; i++) {
      var id = parseInt(mes[i].getAttribute('mesid'), 10);
      if (isNaN(id)) continue;
      var m = c2 && Array.isArray(c2.chat) ? c2.chat[id] : null;
      var s = m && typeof m.mes === 'string' ? m.mes : '';
      if (!s) {
        var st = mes[i].querySelector('.mes_text');
        s = st ? String(st.textContent || '') : '';
      }
      if (s && hashText(s) === rec.hash) {
        var d = Math.abs(id - rec.mesid);
        if (d < bestDist) {
          bestDist = d;
          best = mes[i];
        }
      }
    }
    if (best) return { el: best, exact: false };
    var nearest = null;
    var nearestId = -1;
    for (var j = 0; j < mes.length; j++) {
      var mid = parseInt(mes[j].getAttribute('mesid'), 10);
      if (isNaN(mid)) continue;
      if (mid <= rec.mesid && mid > nearestId) {
        nearestId = mid;
        nearest = mes[j];
      }
    }
    if (!nearest) nearest = mes[0];
    return nearest ? { el: nearest, exact: false } : null;
  }

  function applyRestore(el, rec, versionChanged) {
    var found = findTarget(el, rec);
    if (!found) return false;
    state.programmaticUntil = Date.now() + 500;
    var before = el.scrollTop;
    if (rec.atBottom || (versionChanged && !found.exact)) {
      el.scrollTop = el.scrollHeight;
    } else {
      var elRect = el.getBoundingClientRect();
      var r = found.el.getBoundingClientRect();
      var currentOffset = elRect.top - r.top;
      var next = el.scrollTop - currentOffset + rec.offset;
      if (isFinite(next)) el.scrollTop = Math.max(0, next);
    }
    dlog('apply', [rec.mesid, rec.atBottom, rec.offset, found.exact, Math.round(before), Math.round(el.scrollTop), !!versionChanged]);
    return found.exact;
  }

  function restoreDraft(rec) {
    if (!rec.draft) return;
    var ta = taEl();
    if (!ta) return;
    if (typeof ta.value === 'string' && ta.value.length > 0) return;
    state.applyingDraft = true;
    try {
      ta.value = rec.draft;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
      if (typeof ta.setSelectionRange === 'function') {
        try { ta.setSelectionRange(rec.draft.length, rec.draft.length); } catch (e) {}
      }
    } catch (e) {
    } finally {
      setTimeout(function () { state.applyingDraft = false; }, 60);
    }
  }

  function ensureTargetRendered(el, rec) {
    if (rec.atBottom || rec.mesid < 0) return true;
    var mes = el.querySelectorAll('.mes[mesid]');
    if (!mes.length) return false;
    var first = parseInt(mes[0].getAttribute('mesid'), 10);
    if (isNaN(first) || rec.mesid >= first) return true;
    var btn = document.getElementById('show_more_messages');
    if (!btn) return false;
    try { btn.click(); } catch (e) { return false; }
    dlog('load_more', [rec.mesid, first]);
    return false;
  }

  function startRestore() {
    var id = identity();
    if (!id) return;
    var key = idKey(id);
    if (state.restoredForKey === key) return;
    var rec = loadRecord(id);
    var run = ++state.restoreRun;
    dlog('start', [key, rec ? [rec.mesid, rec.atBottom, rec.offset, rec.draft ? rec.draft.length : 0] : 'none']);
    if (!rec) {
      state.restoredForKey = key;
      return;
    }
    var tries = 0;
    var lastTop = -1;
    var stable = 0;
    var fallbackShown = state.lastToastKey === key;
    var startedAt = Date.now();
    var curMeta = storyMeta();
    var versionChanged = !!(rec.dataVersion && curMeta.dataVersion && rec.dataVersion !== curMeta.dataVersion);

    function finish() {
      if (run !== state.restoreRun) return;
      if (currentKey() !== key) return;
      state.restoredForKey = key;
      dlog('finish', [rec.mesid, rec.atBottom, rec.draft ? rec.draft.length : 0, versionChanged]);
      diagSend('restore', {
        ms: Date.now() - startedAt,
        mesid: rec.mesid,
        atBottom: rec.atBottom ? 1 : 0,
        draft: rec.draft ? rec.draft.length : 0,
        versionChanged: versionChanged ? 1 : 0,
        route: String(rec.routeId || '').slice(0, 60),
        ver: String(rec.dataVersion || '').slice(0, 40)
      });
      touch(false);
    }

    function step() {
      if (run !== state.restoreRun) { dlog('step_cancel', [run, state.restoreRun]); return; }
      if (currentKey() !== key) { dlog('step_keychange'); return; }
      if (state.userTouchedAt > startedAt) {
        state.restoredForKey = key;
        dlog('step_usertouch', tries);
        return;
      }
      var el = chatEl();
      var mes = el ? el.querySelectorAll('.mes[mesid]') : null;
      if (!el || !mes || !mes.length) {
        if (++tries <= 14) setTimeout(step, 350);
        else finish();
        return;
      }
      if (!ensureTargetRendered(el, rec)) {
        tries++;
        if (tries <= 30) setTimeout(step, 400);
        else finish();
        return;
      }
      var exact = applyRestore(el, rec, versionChanged);
      restoreDraft(rec);
      if (!exact && !fallbackShown) {
        fallbackShown = true;
        state.lastToastKey = key;
        dlog('fallback', [rec.mesid, versionChanged]);
        toast(versionChanged
          ? '剧情数据已更新，已回到最新位置（草稿已恢复）'
          : '上次阅读位置已变化，已定位到最近的楼层');
      }
      var top = el.scrollTop;
      if (Math.abs(top - lastTop) < 3) stable++; else stable = 0;
      lastTop = top;
      tries++;
      if (tries < 2 || (tries < 9 && stable < 2)) setTimeout(step, 450);
      else finish();
    }

    setTimeout(step, 250);
  }

  function scheduleRestore() {
    state.restoredForKey = '';
    state.restoreRun++;
    var run = state.restoreRun;
    setTimeout(function () {
      if (run !== state.restoreRun) return;
      startRestore();
    }, 350);
  }

  function onChatChanged() {
    var prevKey = state.lastKey || '';
    flush();
    var nowKey = currentKey();
    if (prevKey && nowKey && prevKey !== nowKey) {
      var ta = taEl();
      if (ta && ta.value) {
        state.applyingDraft = true;
        ta.value = '';
        try {
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          ta.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) {}
        setTimeout(function () { state.applyingDraft = false; }, 80);
      }
      state.lastPos = null;
      state.lastPosKey = '';
    }
    if (state.pending) {
      state.backlog.push(state.pending);
      state.pending = null;
    }
    state.restoredForKey = '';
    state.lastKey = nowKey;
    dlog('chat_change', [prevKey, nowKey]);
    scheduleRestore();
  }

  function bindEvents() {
    var c = api();
    if (!c || !c.eventSource || typeof c.eventSource.on !== 'function') return false;
    var ev = c.eventTypes || {};
    var pairs = [
      [ev.CHAT_CHANGED || 'chat_id_changed', onChatChanged],
      [ev.CHAT_LOADED || 'chatLoaded', onChatChanged],
      [ev.MESSAGE_SENT || 'message_sent', function () {
        setTimeout(function () {
          if (state.applyingDraft) return;
          state.userTouchedAt = 0;
          touch(true);
        }, 250);
        setTimeout(function () {
          if (state.applyingDraft) return;
          touch(true);
        }, 1200);
      }],
      [ev.MESSAGE_SWIPED || 'message_swiped', function () { touch(true); }],
      [ev.MESSAGE_DELETED || 'message_deleted', function () { touch(true); }],
      [ev.MESSAGE_EDITED || 'message_edited', function () { touch(true); }],
      [ev.MORE_MESSAGES_LOADED || 'more_messages_loaded', function () { touch(false); }]
    ];
    for (var i = 0; i < pairs.length; i++) {
      try { c.eventSource.on(pairs[i][0], pairs[i][1]); } catch (e) {}
    }
    state.bound = true;
    return true;
  }

  function bindDom() {
    var el = chatEl();
    if (el) {
      el.addEventListener('scroll', function () {
        if (Date.now() < state.programmaticUntil) return;
        touchThrottled();
      }, { passive: true });
      el.addEventListener('pointerdown', markUserTouch, { passive: true });
      el.addEventListener('touchstart', markUserTouch, { passive: true });
      el.addEventListener('wheel', markUserTouch, { passive: true });
    }
    var ta = taEl();
    if (ta) {
      ta.addEventListener('input', function () {
        if (state.applyingDraft) return;
        markUserTouch();
        queueDraft();
      });
      ta.addEventListener('blur', function () { touch(true); });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        markUserTouch();
        touch(true);
      }
    });
    window.addEventListener('pagehide', function () {
      markUserTouch();
      touch(true);
    });
    window.addEventListener('beforeunload', function () { touch(true); });
  }

  function boot() {
    if (!api()) {
      setTimeout(boot, 350);
      return;
    }
    if (!state.ctx) {
      state.ctx = api();
      bindEvents();
      bindDom();
      scheduleRestore();
    } else if (!state.bound) {
      bindEvents();
    }
    if (!state.ctx) setTimeout(boot, 500);
  }

  window.__ytSession = {
    ack: saveResult,
    flush: function () {
      if (!state.applyingDraft) touch(true);
    },
    saveNow: function () { touch(true); },
    state: function () {
      return {
        key: currentKey(),
        restoredFor: state.restoredForKey,
        pending: !!state.pending,
        touched: state.userTouchedAt,
        log: state.log.slice(-40)
      };
    }
  };

  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    if (canSave()) touch(true);
  }, 60000);

  boot();
})();