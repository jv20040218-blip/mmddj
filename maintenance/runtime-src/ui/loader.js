// 运行数据加载器（插件版专用）：56 MB 原文库不进卡，改由插件目录按候选路径取回。
// 设计约束：纯函数 + 可注入 fetch，便于 node 测试；不依赖 document/localStorage。
'use strict';

const DEFAULT_DIR = 'ark-story';
const DEFAULT_FILE = 'story_runtime.json';

// 候选顺序：显式覆盖 > 绝对路径 > 相对路径 > 带 origin 的绝对地址。
// 酒馆静态目录固定为 /scripts/extensions/third-party/<dir>/，相对路径兜底给反代改写前缀的部署。
function candidateUrls(cfg, origin) {
  const c = cfg || {};
  const dir = c.extension_dir || DEFAULT_DIR;
  const file = c.data_file || DEFAULT_FILE;
  const rel = 'scripts/extensions/third-party/' + dir + '/data/' + file;
  const out = [];
  if (c.data_url) out.push(c.data_url);
  out.push('/' + rel, rel, './' + rel);
  if (origin) out.push(String(origin).replace(/\/+$/, '') + '/' + rel);
  return out.filter((v, i) => out.indexOf(v) === i);
}

// 逐个候选尝试；只有解析出带 corpus 的对象才算成功，避免把 404 页面或错误 JSON 当数据。
async function packedStore(mode, packed, bytes) {
  if (typeof indexedDB === 'undefined') return null;
  let db;
  try {
    const key = new URL('.', new URL(packed.url, location.href)).href;
    db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('ark-story-runtime-cache', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('runtime');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('runtime', mode), store = tx.objectStore('runtime');
      const req = mode === 'readonly' ? store.get(key) : store.put({ ...packed, bytes }, key);
      tx.oncomplete = () => {
        const value = req.result;
        resolve(value?.url === packed.url && value.version === packed.version ? value.bytes : null);
      };
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } catch (_) { return null; } finally { db?.close(); }
}

async function decodePacked(bytes, packed) {
  const host = typeof globalThis !== 'undefined' ? globalThis.parent || globalThis : {};
  // Parse into the stable host realm, so the cached corpus cannot retain a
  // disposed card iframe and all of its UI listeners through its prototypes.
  const ResponseClass = host.Response || Response;
  const body = new ResponseClass(bytes);
  const decoded = bytes[0] === 31 && bytes[1] === 139
    ? new ResponseClass(body.body.pipeThrough(new DecompressionStream('gzip'))) : body;
  const json = host.__ARK_TABLET_PARSE__ ? await host.__ARK_TABLET_PARSE__(decoded) : await decoded.json();
  if (json.data_version !== packed.version || !Array.isArray(json.corpus?.nodes)) throw new Error('剧情数据版本不匹配');
  return json;
}

async function loadNativeRuntime(o) {
  const packed = o.config && o.config.packed;
  if (!packed || typeof globalThis === 'undefined') return null;
  try {
    const host = globalThis.parent || globalThis;
    const bridge = globalThis.YtStoryText || host.YtStoryText;
    if (!bridge || typeof bridge.indexUrl !== 'function') return null;
    const packUrl = new URL(packed.url, host.location.href).href;
    let url = String(bridge.indexUrl(packUrl, packed.version) || '');
    for (let attempt = 0; !url && attempt < 8; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      url = String(bridge.indexUrl(packUrl, packed.version) || '');
    }
    if (!url) return null;
    const match = new URL(url).pathname.match(/^\/__yt_story_cache\/([a-f0-9]{64})\/index\.json$/);
    if (!match) return null;
    const response = await o.fetchImpl(url, { cache: 'no-store' });
    if (!response.ok) return null;
    const data = host.__ARK_TABLET_PARSE__ ? await host.__ARK_TABLET_PARSE__(response) : await response.json();
    if (data.data_version !== packed.version || !Array.isArray(data.corpus?.nodes)) return null;
    const cache = new Map();
    data.corpus.texts = new Proxy(data.corpus.texts, {
      get(target, key) {
        if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(target, key)) return target[key];
        if (cache.has(key)) {
          const value = cache.get(key); cache.delete(key); cache.set(key, value); return value;
        }
        const value = String(bridge.readText(match[1], key));
        cache.set(key, value);
        if (cache.size > 64) cache.delete(cache.keys().next().value);
        return value;
      }
    });
    return { data, url, tried: [], native_texts: true };
  } catch (_) { return null; }
}

async function loadUncached(opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl;
  if (typeof fetchImpl !== 'function') throw new Error('loadRuntime 需要 fetch 实现');
  const native = await loadNativeRuntime(o);
  if (native) return native;
  const urls = candidateUrls(o.config, o.origin);
  const tried = [];
  const packed = o.config && o.config.packed;
  if (packed && typeof DecompressionStream === 'function') {
    const cached = await packedStore('readonly', packed);
    if (cached) {
      try { return { data: await decodePacked(cached, packed), url: packed.url, tried }; }
      catch (_) { /* Refill from the server if the stored asset is unreadable. */ }
    }
    try {
      const res = await fetchImpl(packed.url, { cache: 'force-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const json = await decodePacked(bytes, packed);
      // Persistence is best-effort and does not delay the first screen.
      void packedStore('readwrite', packed, bytes);
      return { data: json, url: packed.url, tried };
    } catch (e) { tried.push(packed.url + ' → ' + e.message); }
  }
  for (const url of urls) {
    try {
      const res = await fetchImpl(url, { cache: 'no-cache' });
      if (!res || !res.ok) { tried.push(url + ' → HTTP ' + (res && res.status)); continue; }
      const json = await res.json();
      if (!json || !Array.isArray(json.corpus?.nodes) || (packed?.version && json.data_version !== packed.version)) { tried.push(url + ' → 不是运行数据'); continue; }
      return { data: json, url, tried };
    } catch (e) {
      tried.push(url + ' → ' + ((e && e.message) || String(e)));
    }
  }
  const err = new Error('剧情数据加载失败：' + tried.join('｜'));
  err.tried = tried;
  err.code = 'ARK_STORY_DATA_NOT_FOUND';
  throw err;
}

// The story corpus is immutable. Chat state, projections and snapshots are
// constructed separately by each adapter. Reuse only a verified version, never
// an unversioned override, a native bridge proxy or a failed download.
async function loadRuntime(opts) {
  const packed = opts?.config?.packed;
  if (!packed?.url || !packed.version || typeof opts?.fetchImpl !== 'function') return loadUncached(opts);
  let host, key;
  try {
    host = globalThis.parent || globalThis;
    if (!host.document || globalThis.YtStoryText || host.YtStoryText) return loadUncached(opts);
    key = new URL(packed.url, host.location.href).href + '#' + packed.version;
    const cached = host.__ARK_PARSED_CORPUS__;
    if (cached?.key === key && cached.data?.data_version === packed.version)
      return {data:cached.data,url:cached.url,tried:[],cache:'parsed'};
    if (cached?.key === key && cached.pending) return cached.pending;
  } catch (_) { return loadUncached(opts); }
  const slot = {key};
  slot.pending = loadUncached(opts).then(result=>{
    if (host.__ARK_PARSED_CORPUS__ === slot) {
      if (result.url === packed.url && result.data.data_version === packed.version && !result.native_texts) {
        host.__ARK_PARSED_CORPUS__ = Object.assign(Object.create(null),{key,data:result.data,url:result.url});
      } else delete host.__ARK_PARSED_CORPUS__;
    }
    return result;
  }, error=>{
    if (host.__ARK_PARSED_CORPUS__ === slot) delete host.__ARK_PARSED_CORPUS__;
    throw error;
  });
  host.__ARK_PARSED_CORPUS__ = slot;
  return slot.pending;
}

module.exports = { candidateUrls, loadRuntime, DEFAULT_DIR, DEFAULT_FILE };

