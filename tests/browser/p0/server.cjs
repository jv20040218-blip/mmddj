'use strict';
// Tiny static server for the P0 browser harness.
// Serves the repo, the built runtime, the vendor ESM chunks and a converted worldbook.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
function shippedRuntime() {
  try {
    const rel = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.json'), 'utf8'));
    if (rel.runtime) return path.join(ROOT, rel.runtime);
  } catch (_) {}
  return path.join(ROOT, 'runtime-v1.9.6-pre5.mjs');
}
const RUNTIME = process.env.ARK_RUNTIME || shippedRuntime();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
};

function bookJson() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/base_worldbook.json'), 'utf8'));
  return JSON.stringify(raw);
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function safeJoin(base, urlPath) {
  const p = path.normalize(path.join(base, decodeURIComponent(urlPath)));
  return p.startsWith(base) ? p : null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p = url.pathname;
  if(p==='/srcdoc-host.html'){
    const base='http://'+req.headers.host+'/';
    const child=fs.readFileSync(path.join(ROOT,'tests/browser/p0/index.html'),'utf8').replace('<head>','<head><base href="'+base+'">');
    const encoded=JSON.stringify(child).replaceAll('<','\\u003c');
    return send(res,200,'<!doctype html><html><body><script>const f=document.createElement("iframe");f.id="TH-script--character--test";f.style.display="none";f.srcdoc='+encoded+';document.body.appendChild(f);</script></body></html>',MIME['.html']);
  }
  if (p === '/iframe-host.html') return send(res, 200,
    '<!doctype html><html><body><iframe src="/?framed=1" style="width:100%;height:100vh"></iframe></body></html>', MIME['.html']);
  if (p === '/' || p === '/index.html') p = '/tests/browser/p0/index.html';
  if (p === '/runtime.js') {
    try { return send(res, 200, fs.readFileSync(RUNTIME), MIME['.js']); }
    catch (e) { return send(res, 500, 'runtime missing: ' + e.message); }
  }
  if (p === '/tests/browser/p0/book.json') return send(res, 200, bookJson(), MIME['.json']);
  if (p === '/scripts/extensions/third-party/ark-story/data/story_runtime.json') {
    if (!server.__story) server.__story = fs.readFileSync(path.join(ROOT, 'data/story_runtime.json'));
    return send(res, 200, server.__story, MIME['.json']);
  }
  if (p.startsWith('/scripts/extensions/third-party/mmddj/vendor/')) {
    const file = safeJoin(path.join(ROOT, 'vendor'), p.replace('/scripts/extensions/third-party/mmddj/vendor/', '/'));
    if (file && fs.existsSync(file)) return send(res, 200, fs.readFileSync(file), MIME['.mjs']);
    return send(res, 404, 'vendor not found');
  }
  const file = safeJoin(ROOT, p);
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found: ' + p);
  return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  process.stdout.write(JSON.stringify({ port }) + '\n');
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
