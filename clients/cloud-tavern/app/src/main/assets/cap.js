(function () {
  if (window.__ytCapDone) return;
  window.__ytCapDone = true;

  var out = {
    esm: ('noModule' in HTMLScriptElement.prototype),
    dimport: 'missing',
    iframe: false,
    idb: '?',
    ds: (typeof DecompressionStream !== 'undefined'),
    sw: false,
    ctrl: false,
    ua: navigator.userAgent
  };
  var sent = false;
  var pending = 2;

  function send() {
    if (sent) return;
    sent = true;
    try {
      out.type = 'cap';
      out.t = Date.now();
      window.YtDiag.post(JSON.stringify(out));
    } catch (e) {}
  }

  function step() {
    pending--;
    if (pending <= 0) send();
  }

  try {
    var f = document.createElement('iframe');
    f.style.display = 'none';
    f.src = 'about:blank';
    document.documentElement.appendChild(f);
    out.iframe = !!(f.contentWindow && f.contentDocument);
    document.documentElement.removeChild(f);
  } catch (e) {}

  try {
    var open = indexedDB.open('__yt_cap_probe');
    open.onsuccess = function () {
      out.idb = 'ok';
      try {
        open.result.close();
        indexedDB.deleteDatabase('__yt_cap_probe');
      } catch (e) {}
      step();
    };
    open.onerror = function () {
      out.idb = 'fail';
      step();
    };
  } catch (e) {
    out.idb = 'missing';
    step();
  }

  try {
    var imp = new Function('return import("data:text/javascript,export default 1")');
    var p = imp();
    if (p && typeof p.then === 'function') {
      // A rejection still proves the parser supports dynamic import; only a throw means missing.
      p.then(function () { out.dimport = 'ok'; step(); }, function () { out.dimport = 'ok'; step(); });
    } else {
      out.dimport = 'ok';
      step();
    }
  } catch (e) {
    out.dimport = 'fail';
    step();
  }

  try {
    out.sw = ('serviceWorker' in navigator);
    out.ctrl = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  } catch (e) {}

  setTimeout(send, 2500);
})();
