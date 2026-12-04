'use strict';
/*
 * Build 1.9.7: console lifecycle patch (P0) + 1.9.7 story modules + arc layer.
 * Base is runtime-v1.9.6-pre5.mjs, which already carries the reviewed console compat
 * patches (renderer, book bridge, scenario switch). Story modules are re-injected from
 * maintenance/runtime-src so the source of truth stays readable.
 *
 *   node scripts/build_1_9_7.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const VERSION = '1.9.7';
const CARD_NAME = '明日方舟·剧情完整版（1.9.7）';

const lfText = value => value.split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10));
const compat = require(path.join(ROOT, 'tools/console_compat.cjs'));
const codec = require('./png_card.cjs');
require('./build_tablet_assets.cjs').buildTabletAssets(ROOT);

// Normalise to LF before hashing: .gitattributes stores this file with eol=lf, so a
// CRLF build would produce a card whose embedded script no longer matches the checkout.
let runtime = fs.readFileSync(path.join(ROOT, 'runtime-v1.9.6-pre5.mjs'), 'utf8');
runtime = runtime.split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10));
const baseResolver=require('../tools/runtime_base.cjs').resolveRuntimeBase;
const oldImport="const e=await import(new URL('vendor/pinia.mjs',window.parent?.__ARK_STORY_EXTENSION__?.base || (window.location.origin+'/scripts/extensions/third-party/mmddj/')).href);";
if(runtime.split(oldImport).length!==2)throw Error('Runtime first import anchor is not unique');
runtime=runtime.replace(oldImport,'const __ARK_RUNTIME_BASE__=('+baseResolver.toString()+')(globalThis);const e=await import(new URL(\'vendor/pinia.mjs\',__ARK_RUNTIME_BASE__).href);');
runtime = compat.patchConsoleLifecycle(runtime);
runtime = compat.patchConsoleToggleBridge(runtime);
runtime = compat.patchConsoleToggleDedupe(runtime);
// Refresh serialized helpers as well as the readable story modules.
const renderStart = runtime.indexOf('const __ARK_CONSOLE_RENDER__=');
const renderEnd = runtime.indexOf(';var t={261(', renderStart);
if (renderStart < 0 || renderEnd < renderStart) throw new Error('Console renderer anchors changed');
runtime = runtime.slice(0, renderStart) +
  'const __ARK_CONSOLE_RENDER__=(' + compat.createConsoleRenderer.toString() + ')' +
  runtime.slice(renderEnd);
const cssStart = runtime.indexOf("s.id='ark-console-fullscreen-css';s.textContent=");
const cssEnd = runtime.indexOf(';document.head.appendChild(s);', cssStart);
if (cssStart < 0 || cssEnd < cssStart) throw new Error('Console CSS anchors changed');
runtime = runtime.slice(0, cssStart) + "s.id='ark-console-fullscreen-css';s.textContent=" +
  JSON.stringify(compat.CONSOLE_LAYOUT_CSS) + runtime.slice(cssEnd);
const dataManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/data_manifest.json'), 'utf8'));
const releaseInput = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.json'), 'utf8'));
if (dataManifest.data_version !== releaseInput.data_version) throw new Error('Data manifest version mismatch');
runtime = runtime.replace(/__ext\.packed\.version==="[0-9a-f]{12}"/g,
  '__ext.packed.version===' + JSON.stringify(releaseInput.data_version));

// Re-inject every story module from source; add the new arc module.
const replaced = [];
runtime = runtime.replace(/__def\("([^"]+)",function\(module,exports,require\)\{\n([\s\S]*?)\n\}\);/g, (whole, id) => {
  const file = path.join(ROOT, 'maintenance/runtime-src', id + '.js');
  if (!fs.existsSync(file)) throw new Error('missing source for module ' + id);
  replaced.push(id);
  return '__def(' + JSON.stringify(id) + ',function(module,exports,require){\n' + lfText(fs.readFileSync(file, 'utf8')) + '\n});';
});
if (replaced.length !== 31) throw new Error('expected 31 modules, got ' + replaced.length);

const arcsId = 'core/arcs';
if (!replaced.includes(arcsId)) {
  const body = lfText(fs.readFileSync(path.join(ROOT, 'maintenance/runtime-src', arcsId + '.js'), 'utf8'));
  const block = '__def(' + JSON.stringify(arcsId) + ',function(module,exports,require){\n' + body + '\n});\n';
  const anchor = '__def("core/index",function(module,exports,require){';
  if (runtime.split(anchor).length !== 2) throw new Error('core/index anchor missing');
  runtime = runtime.replace(anchor, block + anchor);
}

// Config: card name/version stay consistent with release.json.
const configRe = /globalThis\.__ARK_STORY_CONFIG__=(\{[^\n]*\});/;
const cfg = JSON.parse(runtime.match(configRe)[1]);
cfg.card_name = CARD_NAME;
cfg.sparse_clone_only = true;
runtime = runtime.replace(configRe, 'globalThis.__ARK_STORY_CONFIG__=' + JSON.stringify(cfg) + ';');
runtime = runtime.replaceAll('1.9.6-pre5', VERSION).replaceAll("card_name:'" + CARD_NAME + "'", "card_name:'" + CARD_NAME + "'");

runtime = lfText(runtime);
const build = sha(runtime).slice(0, 12);
runtime = runtime.replace(/globalThis\.__ARK_STORY_BUILD__="[a-f0-9]+";/, 'globalThis.__ARK_STORY_BUILD__=' + JSON.stringify(build) + ';');
const runtimePath = path.join(ROOT, 'runtime-v' + VERSION + '.mjs');
fs.writeFileSync(runtimePath, runtime);

// Extension bundle: same wrapper shape as the reviewed build.
let cwb = fs.readFileSync(path.join(ROOT, 'extensions/arknights-copy-worldbook/core.bundle.js'), 'utf8');
const moduleIds = [...cwb.matchAll(/^\/\/ ---- ((?:core|ui)\/[^\r\n]+) ----$/gm)].map(m => m[1]);
let rebuilt = cwb.slice(0, cwb.indexOf('// ---- '));
const cwbIds = [...new Set(['core/book_snapshot', ...moduleIds, 'core/native_host', 'core/manager_bridge'])];
for (const id of cwbIds) {
  const body = lfText(fs.readFileSync(path.join(ROOT, 'extensions/arknights-copy-worldbook', id + '.js'), 'utf8'));
  rebuilt += '// ---- ' + id + ' ----\n(function(){\nvar module={exports:{}};var exports=module.exports;\n' + body +
    '\n__cwb_modules[' + JSON.stringify(id) + ']=module.exports;\n__cwb_modules[' + JSON.stringify(id.split('/').at(-1)) + ']=module.exports;\n})();\n';
}
rebuilt += '})(typeof globalThis!=="undefined"?globalThis:this);\n';
fs.writeFileSync(path.join(ROOT, 'extensions/arknights-copy-worldbook/core.bundle.js'), lfText(rebuilt));

// Card: keep the reviewed image, swap name/version/script.
const baseCard = path.join(ROOT, 'cards/ark-story-v1.9.6-pre5.png');
const original = codec.readCard(baseCard);
const card = structuredClone(original.card);
const rules = require('../maintenance/runtime-src/adapter/rules');
const rulesEntry = card.data.character_book.entries.find(e => (e.comment || e.name) === rules.RULES_ENTRY_NAME);
if (!rulesEntry) throw new Error('Card rules entry missing');
rulesEntry.content = rules.RULES_CONTENT;
card.name = card.data.name = CARD_NAME;
card.character_version = card.data.character_version = VERSION;
const script = card.data.extensions.tavern_helper.scripts.find(s => String(s.name).startsWith('ARK_UI'));
script.content = runtime;
script.info = String(script.info || '').split('\n').filter(line => !/^1\.9\.7/.test(line)).join('\n') +
  '\n1.9.7 修复开局切换后控制台按钮失效（旧 Vue 实例与观察器泄漏、消息0正文被清空、重复切换并行写书）；主线改为雪原独立+三篇章；一篇只给一个完整主轴；角色管理改为两排立绘+操纵页。';
const cardPath = path.join(ROOT, 'cards', 'ark-story-v' + VERSION + '.png');
const png = codec.writeCard(original.buffer, original.chunk, card, cardPath);

// release.json / manifest / index.js
const relPath = path.join(ROOT, 'release.json');
const meta = JSON.parse(fs.readFileSync(relPath, 'utf8'));
Object.assign(meta, {
  version: VERSION, tag: 'v' + VERSION, branch: 'release/' + VERSION, released: true, unreleased: false,
  published_date: '2026-11-30', build_id: build, card_script_sha256: sha(Buffer.from(runtime)),
  runtime: 'runtime-v' + VERSION + '.mjs', installer: 'maintenance/install_1_9_7.py'
});
Object.assign(meta.card, {
  name: CARD_NAME, filename: 'ark-story-v' + VERSION + '.png', path: 'cards/ark-story-v' + VERSION + '.png',
  sha256: sha(png), script_sha256: sha(Buffer.from(runtime)), bytes: png.length,
  worldbook_name: cfg.worldbook_name, worldbook_entries: 2049
});
meta.extensions['arknights-copy-worldbook'].manifest_version = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'extensions/arknights-copy-worldbook/manifest.json'), 'utf8')
).version;
meta.changes = (meta.changes || []).filter(s => !/^1\.9\.7/.test(s));
meta.changes.unshift('1.9.7：新增按存档暂停自动推进、常驻跳转、并列角色线与专属条目页。修复开局切换后控制台全部按钮无响应（卸载旧控制台实例/不再清空消息0正文/切换串行）；主线整合为雪原独立+三大连续篇章；全库路线收敛为一篇一个完整主轴；角色管理两排立绘+操纵页；八篇支线归入国家。');
meta.verification = Object.assign({}, meta.verification, {
  model_calls: 0,
  console_lifecycle_browser: 'headless Edge 768x1024 + 390x844 (mock host)',
  real_tablet: 'pending (user signature required)'
});
fs.writeFileSync(relPath, JSON.stringify(meta, null, 2) + '\n');

const pmanifestPath = path.join(ROOT, 'manifest.json');
const pmanifest = JSON.parse(fs.readFileSync(pmanifestPath, 'utf8'));
pmanifest.version = VERSION;
fs.writeFileSync(pmanifestPath, JSON.stringify(pmanifest, null, 2) + '\n');

const manifestPath = path.join(ROOT, 'extensions/arknights-copy-worldbook/manifest.json');
const cmanifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
// Keep the reviewed memory extension version instead of restoring an old release.
fs.writeFileSync(manifestPath, JSON.stringify(cmanifest, null, 2) + '\n');

let index = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
index = index.replace(/data\/story_runtime\.[0-9a-f]{16}\.json\.gz/g, meta.packed_data.path)
  .replace(/version: '[0-9a-f]{12}'/g, "version: '" + meta.data_version + "'")
  .replace(/version: '1\.9\.6-pre5'/g, "version: '" + VERSION + "'");
fs.writeFileSync(path.join(ROOT, 'index.js'), index);

console.log(JSON.stringify({
  version: VERSION, build, modules: replaced.length + 1,
  runtime_sha: sha(Buffer.from(runtime)), card_sha: meta.card.sha256, card_bytes: png.length,
  data_version: meta.data_version, packed: meta.packed_data.path
}, null, 1));
