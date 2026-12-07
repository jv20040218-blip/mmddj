import { createReplyTiming } from './reply-timing.js?v=1.0.0';
// Passive, bounded timing records. Records lengths and fixed headers only; never stores request/response bodies or chat text.
export function installPerformanceMonitor(root = window, options = {}) {
  if (root.__ARK_PERFORMANCE_MONITOR__) return root.__ARK_PERFORMANCE_MONITOR__;
  const doc = root.document, clock = () => root.performance.now();
  const replies = createReplyTiming(root);
  const limit = Math.min(300000, Math.max(1000, options.limit || 200000));
  const session = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const queue = [], recent = [], pending = new Map(), cleanups = [], observers = [];
  const eventSamples = new Map();
  let storedRows = null, lastTrim = 0, reportedDropped = 0;
  let enabled = true, stopped = false, sequence = 0, dropped = 0, database = null;
  let storageError = '', flushing = null, current = null, lastActivity = clock();
  let visibility = doc.visibilityState, lastTick = clock(), pendingCount = 0;
  let lastLag = 0, hookedEvents = false;
  const stamp = ms => Math.round(ms * 10) / 10;
  const visible = () => doc.visibilityState === 'visible';
  // Deliberately exclude queries, fragments, names and credentials embedded in URLs.
  function pathOf(value) {
    try {
      const raw = typeof value === 'string' ? value : value?.url || value?.href || '';
      if (!raw) return '[unknown-resource]';
      const url = new URL(raw, root.location.href);
      if (url.origin !== root.location.origin) return '[external-resource]';
      return url.pathname.split('/').map((part, i, parts) => {
        const safeChatAction = parts[1] === 'api' && parts[2] === 'chats' && i === 3 &&
          ['get','save','delete','rename','export','import','search','recent','group'].includes(part);
        if (i > 1 && /^(characters|chats|user|avatars|backgrounds)$/.test(parts[i - 1]) && !safeChatAction) return '[item]';
        if (parts[1] === 'api' && parts[2] === 'chats' && i > 3 &&
            !(i === 4 && parts[3] === 'group' && ['get','save','delete','import'].includes(part))) return '[item]';
        if (part.length > 64 || /%|@/.test(part)) return '[item]';
        return part;
      }).join('/').slice(0, 180);
    } catch (_) { return '[unknown-resource]'; }
  }
  function record(kind, data = {}, at = clock(), operation = current?.id || null) {
    if (!enabled || stopped) return;
    queue.push({ session, seq: ++sequence, time: stamp(root.performance.timeOrigin + at),
      kind, operation, visible: visible(), ...data });
    if (queue.length > 4000) { queue.shift(); dropped++; }
  }
  function activity() { lastActivity = clock(); }
  function operationAt(at) {
    return [...recent].reverse().find(op => at >= op.start && at <= (op.end || Infinity))?.id || null;
  }
  function endOperation(op, reason) {
    if (!op || op.end) return;
    op.end = clock();delete op.target;
    record('operation_window', { duration_ms: stamp(op.end - op.start), reason,
      // This is observed activity until idle, not proof of application completion.
      pending_requests: op.requests, input_or_scroll_events:op.groupedEvents||1, paint_observed: !!op.paint }, op.start, op.id);
    if (current === op) current = null;
  }
  function targetInfo(target) {
    const element = target?.nodeType === 1 ? target : target?.parentElement;
    const control = element?.closest?.('button,a,input,select,textarea,summary,[role="button"]') || element;
    const area = control?.closest?.('#ark-ui-root,#extensions_settings,#extensions_settings2,#left-nav-panel,#right-nav-panel,#send_form,#chat');
    const id = String(control?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const caption=control?.matches?.('button,a,summary,[role="button"]')?String(control.textContent||'').trim().slice(0,80):'';
    const action=['控制台开关','API设置','预设','连接','发送','暂停','恢复','确认跳转','剧情目录','当前剧情','剧情摘要','角色立绘','存档条目','角色','剧情','设置','导出监测记录','返回开局']
      .find(label=>caption.includes(label)) || '';
    return { action, tag: control?.tagName || '', control: id, area: area?.id || 'page', document_scope: element?.ownerDocument===doc?'top':'same_origin_frame',
      input_type: control?.tagName === 'INPUT' ? String(control.type || '').slice(0, 20) : undefined };
  }
  function onInteraction(event) {
    replies.interaction(event);
    if (!enabled || stopped || event.isComposing) return;
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== 'Escape') return;
    const now = clock();
    if(current && ['input','scroll'].includes(event.type) && current.eventType===event.type &&
      current.target===event.target && now-(current.lastEvent||current.start)<500){
      current.lastEvent=now;current.groupedEvents=(current.groupedEvents||1)+1;activity();return;
    }
    if (current && event.type==='click' && current.eventType==='pointerdown' && current.target===event.target && now-current.start<2000) return;
    endOperation(current, 'next_interaction');
    const op = { id: session + ':' + (sequence + 1), start: now, requests: 0, end: null, eventType:event.type, target:event.target };
    current = op; recent.push(op); if (recent.length > 40) recent.shift();
    record('interaction', { event: event.type, ...targetInfo(event.target) }, now, op.id);
    activity();
    // Two animation-frame callbacks approximate the next rendering opportunity.
    // Do not call this "UI completed" or force layout to obtain it.
    root.requestAnimationFrame(() => root.requestAnimationFrame(() => {
      if (stopped || op.paint) return;
      op.paint = true;
      record('next_paint_opportunity', { duration_ms: stamp(clock() - now) }, now, op.id);
    }));
  }
  function observe(type, callback, extra = {}) {
    try {
      if (!root.PerformanceObserver?.supportedEntryTypes?.includes(type)) return false;
      const observer = new root.PerformanceObserver(list => {
        if (!enabled || stopped) return;
        for (const entry of list.getEntries()) callback(entry);
      });
      observer.observe({ type, buffered: false, ...extra });
      observers.push(observer); return true;
    } catch (_) { return false; }
  }
  function startRequest(url, method, transport, body) {
    const start = clock(), op = current, id = session + ':request:' + (++pendingCount);
    if (op) op.requests++;
    const item = { id, start, operation: op?.id || null, op,
      path: pathOf(url), method: /^[A-Z]{3,10}$/.test(method) ? method : 'OTHER', transport };
    if(pending.size>=1000){
      const oldest=pending.values().next().value;
      pending.delete(oldest.id);if(oldest.op)oldest.op.requests--;
      record('request_capacity_limit',{request:oldest.id,path:oldest.path},clock(),oldest.operation);
    }
    pending.set(id, item); activity();
    record('request_start', { request: id, path: item.path, method: item.method, transport,
      body_chars:typeof body === 'string' ? body.length : null,
      body_bytes:typeof body?.size === 'number' ? body.size : (typeof body?.byteLength === 'number' ? body.byteLength : null) }, start, item.operation);
    return item;
  }
  function finishRequest(item, status, failed, header) {
    if (!pending.delete(item.id)) return;
    if (item.op) item.op.requests--;
    const now = clock(); activity();
    let endpoint = null, result = null;
    try {
      const timing = /(?:^|,)\s*ark_endpoint;dur=([0-9.]+)/.exec(header?.('Server-Timing') || '');
      if (timing && Number.isFinite(Number(timing[1]))) endpoint = Number(timing[1]);
      const code = header?.('X-Ark-Save-Result');
      if (['revision_conflict','integrity_mismatch','empty_chat_overwrite','worldbook_revision_changed'].includes(code)) result = code;
    } catch (_) {}
    record('request_end', { request: item.id, path: item.path, method: item.method,
      transport: item.transport, duration_ms: stamp(now - item.start),
      status, failed: !!failed, endpoint_ms:endpoint, save_result:result, completion: 'response_headers_or_xhr_loadend' }, now, item.operation);
  }
  const originalFetch = root.fetch;
  let wrappedFetch;
  if (typeof originalFetch === 'function') {
    wrappedFetch = function (...args) {
      if (stopped) return originalFetch.apply(this, args);
      const reply = replies.requestStarted(args[0],args[1]);
      if (!enabled && !reply) return originalFetch.apply(this,args);
      const item = enabled ? startRequest(args[0], String(args[1]?.method || args[0]?.method || 'GET').toUpperCase(), 'fetch', args[1]?.body) : null;
      let promise;
      try { promise = originalFetch.apply(this, args); }
      catch (error) { if(item)finishRequest(item, 0, true);replies.requestFailed(reply,error);throw error; }
      return Promise.resolve(promise).then(response => {
        if(item)finishRequest(item, response.status, false, name=>response.headers.get(name));
        return replies.responseReceived(reply,response);
      }, error => { if(item)finishRequest(item, 0, true);replies.requestFailed(reply,error);throw error; });
    };
    root.fetch = wrappedFetch;
  }
  const xhrProto = root.XMLHttpRequest?.prototype, xhrInfo = new WeakMap();
  const originalOpen = xhrProto?.open, originalSend = xhrProto?.send;
  let wrappedOpen, wrappedSend;
  if (xhrProto) {
    wrappedOpen = function (method, url, ...rest) {
      const result = originalOpen.call(this, method, url, ...rest);
      xhrInfo.set(this, { method: String(method).toUpperCase(), url }); return result;
    };
    wrappedSend = function (...args) {
      if (!enabled || stopped) return originalSend.apply(this, args);
      const info = xhrInfo.get(this) || {}, item = startRequest(info.url, info.method || 'GET', 'xhr', args[0]);
      const done = () => finishRequest(item, this.status || 0, !this.status, name=>this.getResponseHeader(name));
      this.addEventListener('loadend', done, { once: true });
      try { return originalSend.apply(this, args); }
      catch (error) { this.removeEventListener('loadend', done); finishRequest(item, 0, true); throw error; }
    };
    xhrProto.open = wrappedOpen; xhrProto.send = wrappedSend;
  }
  // Same-origin script frames share this recorder and persistence queue.
  const frameHooks = new Map();
  function hookFrame(frame) {
    try {
      const win=frame.contentWindow, frameDoc=win?.document;
      if(!frameDoc || frameHooks.get(frame)?.document===frameDoc)return;
      frameHooks.get(frame)?.cleanup();
      const undo=[], fetchBefore=win.fetch, proto=win.XMLHttpRequest?.prototype;
      const openBefore=proto?.open, sendBefore=proto?.send, infos=new WeakMap();
      const wrapped=typeof fetchBefore==='function'?function(...args){
        if(!enabled||stopped)return fetchBefore.apply(this,args);
        const item=startRequest(args[0],String(args[1]?.method||args[0]?.method||'GET').toUpperCase(),'fetch_frame', args[1]?.body);
        try{return Promise.resolve(fetchBefore.apply(this,args)).then(r=>{finishRequest(item,r.status,false,name=>r.headers.get(name));return r;},
          e=>{finishRequest(item,0,true);throw e;});}
        catch(e){finishRequest(item,0,true);throw e;}
      }:null;
      if(wrapped){win.fetch=wrapped;undo.push(()=>{if(win.fetch===wrapped)win.fetch=fetchBefore;});}
      if(proto){
        const open=function(method,url,...rest){const result=openBefore.call(this,method,url,...rest);infos.set(this,{method:String(method).toUpperCase(),url});return result;};
        const send=function(...args){
          if(!enabled||stopped)return sendBefore.apply(this,args);
          const info=infos.get(this)||{},item=startRequest(info.url,info.method||'GET','xhr_frame', args[0]);
          const done=()=>finishRequest(item,this.status||0,!this.status,name=>this.getResponseHeader(name));
          this.addEventListener('loadend',done,{once:true});
          try{return sendBefore.apply(this,args);}catch(e){this.removeEventListener('loadend',done);finishRequest(item,0,true);throw e;}
        };
        proto.open=open;proto.send=send;
        undo.push(()=>{if(proto.open===open)proto.open=openBefore;if(proto.send===send)proto.send=sendBefore;});
      }
      for(const type of ['pointerdown','click','change','input','scroll','keydown']){
        frameDoc.addEventListener(type,onInteraction,{capture:true,passive:true});
        undo.push(()=>frameDoc.removeEventListener(type,onInteraction,true));
      }
      frameHooks.set(frame,{document:frameDoc,cleanup:()=>{for(const fn of undo)try{fn();}catch(_){}}});
    } catch(_) { /* Cross-origin frames cannot be instrumented by the host page. */ }
  }
  function scanFrames(){
    for(const [frame,handle] of frameHooks)if(!frame.isConnected){handle.cleanup();frameHooks.delete(frame);}
    for(const frame of doc.querySelectorAll('iframe'))hookFrame(frame);
  }
  scanFrames();
  const frameTimer=root.setInterval(scanFrames,15000);
  cleanups.push(()=>{root.clearInterval(frameTimer);for(const h of frameHooks.values())h.cleanup();frameHooks.clear();});
  // Capturing load handles navigation without observing the whole chat DOM.
  listenFrameLoads();
  function listenFrameLoads(){
    const loaded=e=>{if(e.target?.tagName==='IFRAME')hookFrame(e.target);};
    doc.addEventListener('load',loaded,true);cleanups.push(()=>doc.removeEventListener('load',loaded,true));
  }
  const scriptSamples = new Map();
  function scriptResource(e) {
    if (e.initiatorType !== 'script') return;
    const path = pathOf(e.name), bytes = e.decodedBodySize || 0;
    if (scriptSamples.size >= 200 || scriptSamples.get(path) === bytes) return;
    scriptSamples.set(path, bytes);
    record('script_resource', {path,decoded_bytes:bytes,encoded_bytes:e.encodedBodySize || 0},e.startTime);
  }
  for (const entry of (root.performance.getEntriesByType?.('resource') || []).slice(-200)) scriptResource(entry);
  const idbProto = root.IDBObjectStore?.prototype, originalGet = idbProto?.get;
  if (originalGet) {
    const wrappedGet = function (...args) {
      const start = clock(), operation = current?.id || null;
      const group = this.transaction.db.name === 'SillyTavern_ChatCompletions' ? 'token-cache' : 'other';
      const request = originalGet.apply(this,args);
      request.addEventListener('success',()=>{
        const elapsed = clock()-start;
        if (elapsed >= 100) record('indexeddb_read',{database:group,duration_ms:stamp(elapsed)},start,operation);
      },{once:true});
      return request;
    };
    idbProto.get = wrappedGet;
    cleanups.push(()=>{if(idbProto.get===wrappedGet)idbProto.get=originalGet;});
  }
  const supported = {
    longtask: observe('longtask', e => {
      activity();
      record('longtask', { duration_ms: stamp(e.duration),
        attribution: (e.attribution || []).slice(0, 4).map(a => ({ type: a.containerType, path: pathOf(a.containerSrc) })) },
      e.startTime, operationAt(e.startTime));
    }),
    event: observe('event', e => {
      // Boundary events multiply by DOM ancestry; retain only unusually slow samples.
      if (/^(?:pointer|mouse)(?:enter|leave|over|out)$/.test(e.name) && e.duration < 1000) return;
      const key = [e.name,e.startTime,e.duration,e.processingStart,e.processingEnd,e.interactionId||0].join(':');
      const previous = eventSamples.get(key);
      if (previous) { previous.count++; return; }
      if (eventSamples.size >= 256) drainEventSamples();
      eventSamples.set(key, { event:e.name, duration_ms:stamp(e.duration),
        input_delay_ms:stamp(e.processingStart-e.startTime),
        handler_ms:stamp(e.processingEnd-e.processingStart), interaction_id:e.interactionId||null,
        count:1, at:e.startTime, operation:operationAt(e.processingStart+2) });
    }, { durationThreshold: 40 }),
    long_animation_frame: observe('long-animation-frame', e => {
      record('long_animation_frame', { duration_ms: stamp(e.duration), blocking_ms: stamp(e.blockingDuration || 0),
        scripts: (e.scripts || []).slice(0, 8).map(s => ({ path: s.sourceURL ? pathOf(s.sourceURL) : '[unknown-script]',
          source_char_position: Number.isFinite(s.sourceCharPosition) ? s.sourceCharPosition : null,
          invoker_type: String(s.invokerType || '').slice(0,60),
          function_name: String(s.sourceFunctionName || '').slice(0,80), duration_ms: stamp(s.duration), forced_layout_ms: stamp(s.forcedStyleAndLayoutDuration || 0) })) },
      e.startTime, operationAt(e.startTime));
    }),
    resource: observe('resource', e => {
      scriptResource(e);
      if (e.duration < 500) return;
      const valid = e.requestStart > 0 && e.responseStart >= e.requestStart &&
        e.responseEnd >= e.responseStart && e.responseEnd - e.requestStart <= e.duration + 2;
      record('slow_resource', { path:pathOf(e.name), duration_ms:stamp(e.duration),
        type:e.initiatorType, response_ms:valid ? stamp(e.responseEnd-e.responseStart) : null,
        ttfb_ms:valid ? stamp(e.responseStart-e.requestStart) : null,
        timing_valid:valid, timing_note:valid ? 'valid' : 'unavailable_or_aborted',
        bytes:e.transferSize || 0 }, e.startTime, operationAt(e.startTime));
    })
  };
  function listen(target, type, callback, opts) {
    target.addEventListener(type, callback, opts);
    cleanups.push(() => target.removeEventListener(type, callback, opts));
  }
  for (const type of ['pointerdown', 'click', 'change', 'input', 'scroll', 'keydown']) listen(doc, type, onInteraction, { capture: true, passive: true });
  listen(doc, 'visibilitychange', () => {
    replies.visibility();
    visibility = doc.visibilityState; lastTick = clock();
    record('visibility', { state: visibility }); flush();
  });
  function tick() {
    const now = clock(), lag = Math.max(0, now - lastTick - 1000); lastTick = now;
    replies.tick(lag);
    if (!enabled) return;
    if (lag > 200) { lastLag = stamp(lag); record('event_loop_lag', { duration_ms: lastLag, visibility }, now); }
    if (current && !current.requests && now - lastActivity > 600) endOperation(current, 'observed_idle');
    else if (current && now - current.start > 120000) endOperation(current, 'observation_limit');
    // Summarize only delayed requests; no per-second persistent heartbeat.
    for (const item of pending.values()) {
      if (now - item.start > 10000 && (!item.reported || now - item.reported > 30000)) {
        item.reported = now;
        record('request_pending', { request: item.id, path: item.path, duration_ms: stamp(now - item.start) }, now, item.operation);
      }
    }
  }
  const heartbeat = root.setInterval(tick, 1000);
  const savedPreference = (() => { try { return root.localStorage.getItem('ark-performance-enabled'); } catch (_) { return null; } })();
  if (savedPreference === 'false') enabled = false;
  const dbReady = new Promise(resolve => {
    try {
      const request = root.indexedDB.open('ark-performance-monitor-v1', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('records', { keyPath: 'id', autoIncrement: true });
        store.createIndex('time', 'time');
      };
      request.onsuccess = () => {
        database = request.result;
        database.onversionchange = () => { database.close(); database = null; storageError = '数据库已关闭'; };
        resolve(database);
      };
      request.onerror = () => { storageError = request.error?.name || '存储不可用'; resolve(null); };
      request.onblocked = () => { storageError = '本地数据库被其他标签页占用'; resolve(null); };
    } catch (e) { storageError = e.name; resolve(null); }
  });
  function transact(storeMode, work) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction('records', storeMode);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || Error('storage_failed'));
      work(tx.objectStore('records'));
    });
  }
  function drainEventSamples() {
    for (const {at,operation,...sample} of eventSamples.values()) record('event_timing',sample,at,operation);
    eventSamples.clear();
  }
  const idle = () => new Promise(resolve => {
    if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(resolve,{timeout:250});
    else root.setTimeout(resolve,0);
  });
  async function trim() {
    if (!database) return;
    const now = Date.now();
    if (storedRows === null || now-lastTrim > 60000) {
      await transact('readonly',store => {
        const request=store.count();request.onsuccess=()=>{storedRows=request.result;};
      });
    } else if (storedRows <= limit) return;
    lastTrim=now;
    // Key-only scans avoid cloning large records, and yield between deletion batches.
    let more=true;
    while (more && database) {
      let removed=0;
      await transact('readwrite',store => {
        const request=store.index('time').openKeyCursor();
        request.onsuccess=()=>{
          const c=request.result;
          if (!c || (storedRows <= limit && c.key >= now-48*3600000)) return;
          store.delete(c.primaryKey);storedRows--;removed++;
          if (removed < 250) c.continue();
        };
      });
      more=removed===250;
      if (more) await idle();
    }
  }
  async function flush() {
    drainEventSamples();
    await dbReady;
    if (flushing) { await flushing; if (queue.length) return flush(); return; }
    if (!database) return;
    flushing=(async()=>{
      while (queue.length && database) {
        const batch=queue.splice(0,200);
        const unreported=dropped-reportedDropped;
        if (unreported) batch.push({session,seq:++sequence,time:Date.now(),kind:'buffer_overflow',count:unreported});
        try {
          await transact('readwrite',store=>{for(const row of batch)store.add(row);});
          if (storedRows!==null) storedRows+=batch.length;
          reportedDropped+=unreported;storageError='';
        } catch (e) {
          storageError=e.name||'保存失败';
          // The transaction is atomic, so retry its original rows on a later flush.
          queue.unshift(...batch.filter(row=>row.kind!=='buffer_overflow'));
          if(queue.length>4000){dropped+=queue.length-4000;queue.splice(0,queue.length-4000);}
          return;
        }
        if(queue.length) await idle();
      }
      try { await trim(); } catch(e) { storageError=e.name||'清理失败'; }
    })();
    try { await flushing; } finally { flushing=null; }
  }
  const saveTimer = root.setInterval(() => { flush().catch(()=>{}); }, 10000);
  listen(root, 'pagehide', () => { record('pagehide'); flush(); });
  async function exportReport() {
    await flush();
    if (database && queue.length) await flush();
    const rows = [];
    if (database) await transact('readonly', store => {
      const request = store.index('time').openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor && rows.length < limit) { rows.push(cursor.value); cursor.continue(); }
      };
    });
    return { format: 'ark-performance-v1', exported_at: new Date().toISOString(),
      session, capabilities: supported, storage_error: storageError, dropped_in_this_page: dropped,
      limits: { rows: limit, retention_hours: 48, memory_queue: 4000 },
      browser: { user_agent: String(root.navigator.userAgent||'').slice(0,200), width: root.innerWidth, height: root.innerHeight, cores: root.navigator.hardwareConcurrency || null },
      notes: ['同源脚本框架请求与点击纳入同一记录器；跨域页面受浏览器限制。', '操作窗口只表示观测到的活动，不等于业务完成。', 'fetch耗时截至响应头，流式下载和模型生成需结合资源与生成事件。',
        '浏览器后台限速单独标记；原始聊天、输入、请求体和响应体均不采集。'],
      records: rows.concat(queue) };
  }
  function hookTavernEvents() {
    if (hookedEvents) return;
    const ctx = root.SillyTavern?.getContext?.(), types = ctx?.eventTypes || ctx?.event_types;
    if (!ctx?.eventSource?.on || !types) return;
    hookedEvents = true;
    for (const key of ['CHAT_CHANGED', 'GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED',
      'MESSAGE_SENT', 'MESSAGE_RECEIVED', 'CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'CHAT_COMPLETION_PROMPT_READY', 'STREAM_TOKEN_RECEIVED']) {
      const name = types[key]; if (!name) continue;
      const fn = (...args) => { replies.event(key,args);
        if(key==='STREAM_TOKEN_RECEIVED')return; // Never persist a row per token.
        activity(); record('tavern_event', { event: key }); };
      ctx.eventSource.on(name, fn);
      cleanups.push(() => { const off = ctx.eventSource.off || ctx.eventSource.removeListener; off?.call(ctx.eventSource, name, fn); });
    }
  }
  hookTavernEvents();
  const uiTimer = root.setInterval(() => {
    hookTavernEvents();
    const target = doc.querySelector('#extensions_settings2') || doc.querySelector('#extensions_settings');
    replies.mount(target);
    if (target && !doc.getElementById('ark-performance-settings')) {
      const panel = doc.createElement('details'); panel.id = 'ark-performance-settings';
      panel.style.cssText = 'padding:10px;border:1px solid currentColor;margin:8px 0';
      const heading = doc.createElement('summary'); heading.textContent = '后台操作耗时监测'; panel.appendChild(heading);
      const status = doc.createElement('p'), controls = doc.createElement('div');
      function update() {
        status.textContent = (enabled ? '正在后台记录' : '已暂停记录') + ' · 本地保留48小时，最多' + limit + '条' +
          (storageError ? ' · ' + storageError : '');
      }
      const toggle = doc.createElement('button'); toggle.type = 'button'; toggle.textContent = '暂停／继续';
      toggle.onclick = () => { api.setEnabled(!enabled); update(); };
      const download = doc.createElement('button'); download.type = 'button'; download.textContent = '导出监测记录';
      download.onclick = async () => {
        download.disabled = true;
        try {
          const report = await exportReport(), url = root.URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }));
          const link = doc.createElement('a'); link.href = url; link.download = '酒馆耗时记录-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
          link.click(); root.setTimeout(() => root.URL.revokeObjectURL(url), 10000); status.textContent = '记录已导出，请保留文件交回分析。';
        } catch (_) { status.textContent = '导出失败，请重试。'; }
        finally { download.disabled = false; }
      };
      const recovery=doc.createElement('a');recovery.href='/scripts/extensions/third-party/ark-performance-monitor/export.html';recovery.textContent='独立导出页面';recovery.target='_blank';recovery.rel='noopener';controls.appendChild(recovery);
      controls.append(toggle, download); panel.append(status, controls); target.appendChild(panel);
      listen(panel, 'toggle', update); update();
      cleanups.push(() => panel.remove());
    }
  }, 2000);
  const api = {
    version: '1.0.4',
    replyTiming: replies,
    status: () => ({ enabled, session, queued: queue.length, dropped, storageError, lastLag, capabilities: supported }),
    setEnabled(on) {
      if (on) enabled = true;
      else { record('monitor_paused'); endOperation(current, 'paused'); enabled = false; }
      try { root.localStorage.setItem('ark-performance-enabled', String(enabled)); } catch (_) {}
      lastTick = clock(); return api.status();
    },
    flush, exportReport,
    async stop() {
      await replies.stop();
      record('monitor_stopped'); endOperation(current, 'stopped'); await flush(); stopped = true;pending.clear();recent.length=0;
      root.clearInterval(heartbeat); root.clearInterval(saveTimer); root.clearInterval(uiTimer);
      for (const observer of observers) observer.disconnect();
      for (const cleanup of cleanups) { try { cleanup(); } catch (_) {} }
      if (root.fetch === wrappedFetch) root.fetch = originalFetch;
      if (xhrProto?.open === wrappedOpen) xhrProto.open = originalOpen;
      if (xhrProto?.send === wrappedSend) xhrProto.send = originalSend;
      database?.close(); database = null;
      if (root.__ARK_PERFORMANCE_MONITOR__ === api) delete root.__ARK_PERFORMANCE_MONITOR__;
    }
  };
  root.__ARK_PERFORMANCE_MONITOR__ = api;
  record('monitor_started', { version: api.version, capabilities: supported });
  return api;
}

