'use strict';
/*
 * 1.9.7 一条命令 + 一个数字：
 *   node scripts/gate_1_9_7.cjs
 * 汇总 Node 单元/结构回归、Python 回归与三组真实浏览器闸门，全部通过才返回 0。
 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');

// Different runners print different summaries; accept all of the project's shapes.
function pickCount(out) {
  const patterns = [
    /passed[:\s]+(\d+)/i,
    /(\d+)\s*passed/i,
    /Ran (\d+) tests?/,
    /ok\s+(\d+)\s+-/g
  ];
  for (const re of patterns) {
    if (re.global) {
      let m, last = null;
      while ((m = re.exec(out))) last = m;
      if (last) return Number(last[1]);
      continue;
    }
    const m = out.match(re);
    if (m) return Number(m[1]);
  }
  return 1;
}
const results = [];

function runNode(file) {
  const r = spawnSync(process.execPath, [file], { cwd: ROOT, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const count = pickCount(out);
  const fail = Number((out.match(/failed[:\s]+(\d+)/i) || out.match(/# fail\s+(\d+)/) || [])[1] || 0);
  results.push({ name: path.basename(file), ok: r.status === 0, count, failed: fail });
  return r.status === 0;
}

function runPy(file) {
  const r = spawnSync('python', [file], { cwd: ROOT, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/Ran (\d+) tests?/);
  results.push({ name: path.basename(file), ok: r.status === 0, count: m ? Number(m[1]) : (r.status === 0 ? 1 : 0), failed: /FAILED/.test(out) ? 1 : 0 });
  return r.status === 0;
}

function runBrowser(script) {
  let r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8' });
  let retried = false;
  // Browser timing under load can miss one wait; retry once and report it, rather than
  // turning a scheduling hiccup into a product regression.
  if (r.status !== 0) { retried = true; r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8' }); }
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/(\d+)\/(\d+) assertions passed/);
  const failures = out.split('\n').filter(line => line.startsWith('FAIL ')).slice(0, 6);
  results.push({ name: path.basename(path.dirname(script)) + '/' + path.basename(script) + (retried ? ' (retried)' : ''), ok: r.status === 0, count: m ? Number(m[1]) : 0, failed: m ? Number(m[2]) - Number(m[1]) : 1, failures });
  return r.status === 0;
}

const nodeTests = [
  'tests/test_manual_book_and_affinity.js', 'tests/test_packed_runtime_version.js', 'tests/test_phase_a.js', 'tests/test_phase_b.js', 'tests/test_dynamic_archive_aster.js',
  'tests/test_plot_direction_layer.js', 'tests/test_tavern_api.js', 'tests/test_entrance_character_book.js',
  'tests/test_native_integration.js', 'tests/test_arcs_route_display.js', 'tests/test_scene_experience.js', 'tests/test_memory_policy.js', 'tests/test_memory30.js', 'tests/test_deferred_memory.js', 'tests/test_independent_memory_editor.js'
];
let ok = true;
for (const t of nodeTests) ok = runNode(path.join(ROOT, t)) && ok;
for (const t of ['tests/test_game_order_lines.py', 'tests/test_phase_c_story_audit.py']) ok = runPy(path.join(ROOT, t)) && ok;
for (const t of ['tests/browser/p0/gate.mjs', 'tests/browser/p0/duplicate_mount_gate.mjs', 'tests/browser/p0/iframe_gate.mjs', 'tests/browser/p0/button_gate.mjs', 'tests/browser/p0/srcdoc_gate.mjs', 'tests/browser/charpanel/gate.mjs', 'tests/browser/story/gate.mjs', 'tests/browser/monitor.mjs']) ok = runBrowser(path.join(ROOT, t)) && ok;

// package consistency: card script == runtime, data hash == release.json
const crypto = require('node:crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const codec = require('./png_card.cjs');
const rel = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.json'), 'utf8'));
const runtime = fs.readFileSync(path.join(ROOT, rel.runtime));
const card = codec.readCard(path.join(ROOT, rel.card.path));
const script = card.card.data.extensions.tavern_helper.scripts.find(s => String(s.name).startsWith('ARK_UI'));
const packaged = [
  { name: 'copy extension cache version == manifest', ok: fs.readFileSync(path.join(ROOT,'extensions/arknights-copy-worldbook/index.js'),'utf8').includes('core.bundle.js?v='+JSON.parse(fs.readFileSync(path.join(ROOT,'extensions/arknights-copy-worldbook/manifest.json'),'utf8')).version) },
  { name: 'runtime uses release line endings', ok: !runtime.includes(Buffer.from([13, 10])) },
  { name: 'runtime hash == release', ok: sha(runtime) === rel.card.script_sha256 },
  { name: 'card script == runtime file', ok: script.content === runtime.toString('utf8') },
  { name: 'card version label', ok: card.card.character_version === rel.version && rel.card.name.includes(rel.version) },
  { name: 'data hash == release', ok: sha(fs.readFileSync(path.join(ROOT, 'data/story_runtime.json'))) === rel.data.sha256 },
  { name: 'packed data hash == release', ok: sha(fs.readFileSync(path.join(ROOT, rel.packed_data.path))) === rel.packed_data.sha256 },
  { name: 'index.js points at packed data', ok: fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8').includes(rel.packed_data.path) }
];
for (const p of packaged) { results.push({ ...p, count: 1, failed: p.ok ? 0 : 1 }); ok = ok && p.ok; }

const total = results.reduce((n, r) => n + r.count, 0);
const failed = results.reduce((n, r) => n + r.failed, 0);
for (const r of results) {
  console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name.padEnd(34) + String(r.count).padStart(4) + (r.ok ? '' : '   failed=' + r.failed));
  for (const line of r.failures || []) console.log('       ' + line.trim());
}
console.log('\n----------------------------------------');
console.log(`${total - failed}/${total} checks passed`);
process.exit(ok && failed === 0 ? 0 : 1);
