(function () {
  if (window.__ytDiagInstalled) return;
  window.__ytDiagInstalled = true;

  function bridge() {
    return window.YtDiag;
  }

  function send(type, data) {
    try {
      var b = bridge();
      if (!b || typeof b.post !== 'function') return;
      var obj = data || {};
      obj.type = type;
      obj.t = Date.now();
      b.post(JSON.stringify(obj));
    } catch (e) {}
  }

  function msgCount() {
    try {
      if (window.SillyTavern && Array.isArray(window.SillyTavern.chat)) {
        return window.SillyTavern.chat.length;
      }
    } catch (e) {}
    return -1;
  }

  function mountedCount() {
    try {
      return document.querySelectorAll('#chat .mes').length;
    } catch (e) {
      return -1;
    }
  }

  function snap() {
    var m = window.performance ? performance.memory : null;
    send('snap', {
      url: location.host,
      msg: msgCount(),
      mounted: mountedCount(),
      dom: document.getElementsByTagName('*').length,
      heap: m ? m.usedJSHeapSize : -1,
      vis: document.visibilityState
    });
  }

  snap();
  setInterval(snap, 5000);

  try {
    var obs = new PerformanceObserver(function (list) {
      var entries = list.getEntries();
      for (var i = 0; i < entries.length; i++) {
        send('longtask', { dur: Math.round(entries[i].duration) });
      }
    });
    obs.observe({ entryTypes: ['longtask'] });
  } catch (e) {}

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t) return;
    send('click', {
      tag: t.tagName || '',
      id: String(t.id || '').slice(0, 60),
      cls: (typeof t.className === 'string' ? t.className : '').slice(0, 80),
      msg: msgCount()
    });
  }, true);

  document.addEventListener('visibilitychange', function () {
    send('vis', { state: document.visibilityState, msg: msgCount() });
  });

  window.addEventListener('error', function (e) {
    send('jserr', { msg: String((e && e.message) || '').slice(0, 200) });
  });

  // Distinguishes resources that came from a cache (transferSize 0 with a decoded size) from
  // ones the network actually delivered. Same-origin resources report real sizes.
  function resStats() {
    try {
      var es = performance.getEntriesByType('resource');
      var zero = 0;
      var saved = 0;
      var total = 0;
      for (var i = 0; i < es.length; i++) {
        var e = es[i];
        var d = e.decodedBodySize || 0;
        var t = e.transferSize || 0;
        if (d > 0) total += d;
        if (t === 0 && d > 0) {
          zero++;
          saved += d;
        }
      }
      send('res', { zero: zero, saved: saved, total: total, n: es.length });
    } catch (e) {}
  }

  setTimeout(resStats, 3000);
  setInterval(resStats, 20000);
})();
