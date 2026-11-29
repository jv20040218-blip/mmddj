/*
 * Minimal SillyTavern 1.19 + TavernHelper mock for the in-card console (ARK_STATUSBAR).
 * Purpose: reproduce the real mount / scenario-switch lifecycle in a browser without a
 * server. Only the APIs the card touches are implemented; every side effect is observable
 * through window.__harness so the P0 test can assert on the actual DOM and listeners.
 */
(function () {
  'use strict';

  const BASE_BOOK = '明日方舟剧情模块·附加世界书_三级目录_v5_0 (1.9.4 纯净版)';
  const CARD_NAME = '明日方舟·剧情完整版（1.9.6-pre5）';

  const H = {
    errors: [],
    logs: [],
    reloadCount: 0,
    saveCount: 0,
    saveDelayMs: 0,
    reloadDelayMs: 0,
    failSave: false,
    reloadSkipWhileBusy: false,
    busy: false,
    book: [],
    bookWrites: 0,
    lastBookWriteMs: 0,
    printCount: 0
  };

  function record(kind, payload) {
    H.logs.push({ t: Math.round(performance.now()), kind, payload });
    if (H.logs.length > 400) H.logs.shift();
  }
  window.__harness = H;

  // ---------- event bus ----------
  const listeners = new Map();
  const event_types = {
    CHAT_CHANGED: 'chat_changed',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_DELETED: 'message_deleted',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_SWIPED: 'message_swiped',
    GENERATION_STARTED: 'generation_started',
    GENERATION_ENDED: 'generation_ended',
    WORLDINFO_UPDATED: 'worldinfo_updated',
    WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
    SETTINGS_UPDATED: 'settings_updated',
    CHAT_CREATED: 'chat_created'
  };
  const eventSource = {
    on(type, cb) { (listeners.get(type) || listeners.set(type, []).get(type)).push(cb); return { stop() {} }; },
    async emit(type, ...args) { for (const cb of listeners.get(type) || []) { try { await cb(...args); } catch (e) { record('listener-error', String(e && e.message)); } } }
  };

  // ---------- chat ----------
  const openA = '【开局 A】博士在罗德岛醒来，阿米娅在门外等你。';
  const openB = '【开局 B】你在雪原上醒来，风雪中有人靠近。';
  const openC = '【开局 C】伦蒂尼姆的雨夜，街道空无一人。';
  // The shipped card has 62 openings; keep the same width so swipe ids used by the
  // real scenario list resolve here too.
  const swipes = [openA, openB, openC];
  for (let i = swipes.length; i < 62; i++) swipes.push('【开局 ' + i + '】第 ' + i + ' 个开场的正文。');
  const chat = [{
    name: '明日方舟', is_user: false, is_system: false,
    mes: openA, swipes, swipe_id: 0
  }];
  const saved = { copy: null };
  saved.copy = JSON.parse(JSON.stringify(chat));

  function printMessages() {
    H.printCount++;
    const $chat = window.jQuery('#chat');
    $chat.empty();
    chat.forEach((m, i) => {
      const $mes = window.jQuery('<div class="mes"></div>').attr('mesid', String(i));
      if (m.is_user) $mes.attr('is_user', 'true');
      $mes.append('<div class="mes_block"><div class="mes_text"></div></div>');
      $mes.find('.mes_text').text(m.mes);
      $chat.append($mes);
    });
    record('print', { count: chat.length, swipe: chat[0] && chat[0].swipe_id });
  }

  async function saveChat() {
    H.saveCount++;
    record('save-start', { delay: H.saveDelayMs, fail: H.failSave });
    if (H.saveDelayMs) await new Promise(r => setTimeout(r, H.saveDelayMs));
    if (H.failSave) { record('save-fail'); throw new Error('mock save rejected'); }
    saved.copy = JSON.parse(JSON.stringify(chat));
    record('save-ok');
  }

  async function reloadCurrentChat() {
    if (H.reloadSkipWhileBusy && H.busy) { record('reload-skipped-busy'); return undefined; }
    H.busy = true;
    try {
      H.reloadCount++;
      record('reload-start');
      window.jQuery('#chat').children().remove();
      chat.length = 0;
      if (H.reloadDelayMs) await new Promise(r => setTimeout(r, H.reloadDelayMs));
      // getChat(): real ST re-reads the file from disk
      const data = JSON.parse(JSON.stringify(saved.copy));
      chat.push(...data);
      printMessages();
      await eventSource.emit(event_types.CHAT_CHANGED, 'mock-chat');
      record('reload-done');
    } finally {
      H.busy = false;
    }
  }

  // ---------- worldbook ----------
  function rows() { return H.book.map(e => ({ ...e, strategy: { ...(e.strategy || {}) }, keys: e.strategy && e.strategy.keys || [] })); }

  window.getCharWorldbookNames = () => location.search.includes('bookPending=1') ? new Promise(()=>{}) : ({ primary: BASE_BOOK, additional: [] });
  window.getCurrentCharacterName = () => CARD_NAME;
  window.getWorldbook = async (name) => { if (name !== BASE_BOOK) throw new Error('no such book ' + name); return rows(); };
  window.updateWorldbookWith = async (name, updater) => {
    if (name !== BASE_BOOK) throw new Error('no such book ' + name);
    const t0 = performance.now();
    const next = await updater(rows().map(e => ({ ...e })));
    H.book = next.map(e => ({ ...e }));
    H.bookWrites++;
    H.lastBookWriteMs = Math.round(performance.now() - t0);
    record('book-write', { entries: H.book.length, ms: H.lastBookWriteMs });
    await eventSource.emit(event_types.WORLDINFO_UPDATED, name, {});
    return true;
  };
  window.getWorldbookNames = () => [BASE_BOOK];
  window.getGlobalWorldbookNames = () => [];

  // ---------- misc TavernHelper / ST globals ----------
  const scriptButtons = [];
  function showScriptButton(button){
    const doc=window.parent.document;
    let tray=doc.querySelector('#ark-test-helper-buttons');
    if(!tray){tray=doc.createElement('div');tray.id='ark-test-helper-buttons';tray.style.cssText='position:fixed;top:0;right:0;z-index:100;background:white;color:black';doc.body.appendChild(tray);}
    if([...tray.children].some(n=>n.textContent===button.name))return;
    const node=doc.createElement('div');node.className='qr--button menu_button interactable';node.textContent=button.name;
    node.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();H.helperButtonEmits=(H.helperButtonEmits||0)+1;eventSource.emit(window.getButtonEvent(button.name));});
    tray.appendChild(node);
  }
  window.appendInexistentScriptButtons = (list) => { for (const b of list) if (!scriptButtons.some(x => x.name === b.name)){scriptButtons.push(b);showScriptButton(b);} };
  window.getButtonEvent = () => 'ARK_TEST_BUTTON';
  if(location.search.includes('bookPending=1'))showScriptButton({name:'📖 控制台开关'});
  H.dropHelperButtonCallbacks=()=>listeners.delete(window.getButtonEvent('📖 控制台开关'));
  window.eventOn = (type, cb) => { const h = eventSource.on(type, cb); return { stop() { h.stop(); } }; };
  window.eventOnce = (type, cb) => window.eventOn(type, cb);
  window.tavern_events = event_types;
  window.getScriptId = () => 'ark-p0-harness';
  window.getVariables = () => ({});
  window.insertOrAssignVariables = async () => {};
  window.replaceVariables = async () => {};
  window.getLastMessageId = () => chat.length - 1;
  window.getChatMessages = () => chat.map((m, i) => ({ message_id: i, message: m.mes, is_user: !!m.is_user, name: m.name }));
  window.formatAsTavernRegexedString = s => s;

  const toast = [];
  window.toastr = {
    info(msg, title) { toast.push({ type: 'info', msg, title }); return window.jQuery('<div class="toast"><div class="toast-message"></div></div>'); },
    success(msg, title) { toast.push({ type: 'success', msg, title }); return window.jQuery('<div class="toast-success"><div class="toast-message"></div></div>'); },
    warning(msg, title) { toast.push({ type: 'warning', msg, title }); return window.jQuery('<div class="toast-warning"><div class="toast-message"></div></div>'); },
    error(msg, title) { toast.push({ type: 'error', msg, title }); record('toast-error', String(msg)); return window.jQuery('<div class="toast-error"><div class="toast-message"></div></div>'); },
    clear() {}, remove() {}
  };
  window.__toasts = toast;

  window.SillyTavern = {
    chat,
    characters: [{ name: '明日方舟', avatar: 'ark.png', data: { extensions: { world: BASE_BOOK, tavern_helper: { scripts: [{ name: 'ARK_UI v6.1.5', content: '' }] } } } }],
    this_chid: 0,
    characterId: 0,
    chatId: 'mock-chat',
    chatMetadata: { variables: {}, world_info: null },
    saveChat,
    reloadCurrentChat,
    saveSettingsDebounced() {},
    getContext() {
      return {
        chat, characters: this.characters, characterId: 0, chatId: 'mock-chat',
        chatMetadata: this.chatMetadata, eventSource, eventTypes: event_types,
        saveChat, reloadCurrentChat,
        getCurrentChatId: () => 'mock-chat',
        getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
        generateRaw: async () => ''
      };
    }
  };
  if (!location.search.includes('framed=1')) window.parent = window;

  // ---------- instrumentation ----------
  window.addEventListener('error', e => H.errors.push({ type: 'error', message: String(e.message) }));
  window.addEventListener('unhandledrejection', e => H.errors.push({ type: 'rejection', message: String(e.reason && (e.reason.stack || e.reason.message) || e.reason) }));
  const origError = console.error.bind(console);
  console.error = function (...args) { H.errors.push({ type: 'console', message: args.map(a => (a && a.stack) || String(a)).join(' ') }); origError(...args); };

  // Load the real 2049-entry book, then paint the first message.
  window.__boot = (async () => {
    const res = await fetch('/tests/browser/p0/book.json');
    const raw = await res.json();
    H.book = Object.values(raw.entries || {}).map(e => ({
      uid: Number(e.id),
      name: e.comment || e.name || '',
      enabled: !e.disable,
      content: e.content || '',
      constant: !!e.constant,
      strategy: { type: e.constant ? 'constant' : 'selective', keys: e.key || e.keys || [], keys_secondary: e.keysecondary || [] }
    }));
    record('book-loaded', { entries: H.book.length });
    printMessages();
    return true;
  })();
})();
