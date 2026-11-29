'use strict';
/*
 * 1.9.7 data patch: arc aggregation, route display convergence, side-story countries.
 *
 * Additive only:
 *  - every existing story_id / route_id / scene_id / node_id is kept untouched;
 *  - the arc layer references existing routes and scenes, it never renumbers anything;
 *  - route_display only decides which entry is shown by default, old routes stay readable.
 *
 *   node scripts/patch_1_9_7_data.cjs [--check]
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data/story_runtime.json');
const checkOnly = process.argv.includes('--check');

const raw = fs.readFileSync(DATA, 'utf8');
const d = JSON.parse(raw);
const nav = d.navigation;
const routes = d.routes.routes;
const routeById = new Map(routes.map(r => [r.route_id, r]));
const stories = d.catalog.stories;
const storyById = new Map(stories.map(s => [s.story_id, s]));
const sceneById = new Map(d.scenes.scenes.map(s => [s.scene_id, s]));
const actorById = new Map(d.actors.actors.map(a => [a.actor_id, a]));

// ---------------------------------------------------------------------------
// 1. Side stories -> countries
// ---------------------------------------------------------------------------
const COUNTRY_MOVES = [
  { story: 'official_330c720342', group: 'side_kazdel', label: '卡兹戴尔' },
  { story: 'official_4727614b55', group: 'side_iberia_aegir', label: '伊比利亚-阿戈尔' },
  { story: 'official_173ae8099f', group: 'side_iberia_aegir', label: '伊比利亚-阿戈尔' },
  { story: 'official_4a00033104', group: 'side_rim_billiton', label: '雷姆必拓' },
  { story: 'official_75be9a34ba', group: 'side_kjerag', label: '谢拉格' },
  { story: 'official_415b2c8c6a', group: 'side_columbia', label: '哥伦比亚' },
  { story: 'official_cdf6508693', group: 'side_victoria', label: '维多利亚' },
  { story: 'official_82b82dd3d8', group: 'side_laterano', label: '拉特兰' }
];

function ensureRimBilliton() {
  let g = nav.groups.find(x => x.group_id === 'side_rim_billiton');
  if (!g) {
    g = {
      group_id: 'side_rim_billiton', label: '雷姆必拓', kind: 'country', display_order: 20,
      order_basis: '用户2026-11-29指定：补建国家分组', entry_ids: [], presentation: 'country_tree'
    };
    nav.groups.push(g);
  }
  return g;
}

const moved = [];
if (!nav.entries) nav.entries = [];
for (const mv of COUNTRY_MOVES) {
  const supp = (nav.supplementary || []).find(e => e.story_id === mv.story);
  const group = mv.group === 'side_rim_billiton' ? ensureRimBilliton() : nav.groups.find(g => g.group_id === mv.group);
  if (!supp || !group) { moved.push({ story: mv.story, ok: false, reason: supp ? 'no_group' : 'no_entry' }); continue; }
  let entry = nav.entries.find(e => e.entry_id === supp.entry_id);
  if (!entry) {
    entry = {
      entry_id: supp.entry_id,
      story_id: supp.story_id,
      group_id: group.group_id,
      display_title: supp.title,
      sequence_order: (group.entry_ids.length || 0) + 1,
      chapter_number: null,
      narrative_layer: 'story',
      date_display: supp.date_display || '暂无',
      date_precision: supp.date_precision || null,
      date_review_status: supp.date_review_status || null,
      canonical_window_snapshot: supp.canonical_window_snapshot || null,
      route_ids: supp.route_ids || [],
      default_route_id: supp.default_route_id,
      node_count: supp.node_count || 0,
      availability: supp.availability || 'provided',
      source_relative_path: supp.source_relative_path || null,
      source_file_label: supp.source_file_label || supp.title,
      aliases: [supp.title],
      promoted_from: 'supplementary',
      promoted_reason: '用户2026-11-29指定国家归属；正文与稳定ID不变'
    };
    nav.entries.push(entry);
  } else {
    entry.group_id = group.group_id;
    entry.promoted_from = entry.promoted_from || 'supplementary';
  }
  if (!group.entry_ids.includes(entry.entry_id)) group.entry_ids.push(entry.entry_id);
  supp.catalog_hidden = true;
  supp.catalog_hidden_reason = '已迁入「' + mv.label + '」目录；保留原入口仅用于旧存档定位';
  supp.group_id = group.group_id;
  supp.promoted_to_group = group.group_id;
  moved.push({ story: mv.story, ok: true, group: group.group_id, entry: entry.entry_id });
}

// ---------------------------------------------------------------------------
// 2. Route display convergence (read_mode / primary / curated perspectives)
// ---------------------------------------------------------------------------
function sceneName(id) { const s = sceneById.get(id); return s ? (s.title || s.completion_criteria || id) : id; }
function actorName(id) { const a = actorById.get(id); return a ? a.canonical_name : null; }
function routeLabel(route) {
  if (!route) return '未知路线';
  if (route.display_label) return route.display_label;
  const names = (route.focus_actor_ids || []).map(actorName).filter(Boolean);
  if (names.length) return names.join('、') + '线';
  if (route.line_code === 'game_order') return '年表顺序';
  if (route.line_code === 'main' || route.line_code === 'official_complete') return '完整剧情线';
  return '独立片段（' + String(route.line_code || route.route_id).slice(-6) + '）';
}

const BABEL = 'official_330c720342';
const BABEL_KEEP = ['特蕾西娅', '特雷西斯', '博士', '凯尔希'];
const BABEL_DROP = ['阿米娅', '可露希尔'];

const CAP_PERSPECTIVES = 4;
function entryFor(storyId) {
  return nav.entries.find(e => e.story_id === storyId) || (nav.supplementary || []).find(e => e.story_id === storyId) || null;
}

const display = { schema: 1, generated_at: '2026-11-29', order_basis: '现有 route 场景集合与焦点人物；不合并、不改写正文', stories: {} };
const audit = { duplicate_order: 0, folded_internal: 0, perspectives: 0, legacy: 0, stories: 0 };

for (const story of stories) {
  const rs = routes.filter(r => r.story_id === story.story_id && !r.catalog_alias_of);
  if (!rs.length) continue;
  const entry = entryFor(story.story_id);
  const sorted = rs.slice().sort((a, b) => b.ordered_scene_ids.length - a.ordered_scene_ids.length || String(a.route_id).localeCompare(String(b.route_id)));
  let primary = (entry && routeById.get(entry.default_route_id)) || sorted[0];
  if (!primary || !(primary.ordered_scene_ids || []).length) primary = sorted[0];
  if (!primary) continue;
  const primarySet = new Set(primary.ordered_scene_ids);
  const sameOrder = r => r.ordered_scene_ids.length === primary.ordered_scene_ids.length && r.ordered_scene_ids.every((id, i) => id === primary.ordered_scene_ids[i]);
  const rec = {
    story_id: story.story_id, title: story.title, read_mode: 'full',
    primary_route_ref: primary.route_id,
    primary_label: routeLabel(primary) === '完整剧情线' ? '完整剧情' : routeLabel(primary),
    primary_scene_count: primary.ordered_scene_ids.length,
    route_count: rs.length,
    curated_perspectives: [], internal_refs: [], legacy_refs: []
  };
  const others = rs.filter(r => r.route_id !== primary.route_id);
  for (const r of others) {
    if (sameOrder(r)) { rec.internal_refs.push({ route_id: r.route_id, label: routeLabel(r), reason: 'duplicate_order' }); audit.duplicate_order++; continue; }
    const order = r.ordered_scene_ids || [];
    const inside = order.length && order.every(id => primarySet.has(id));
    const outside = order.filter(id => !primarySet.has(id)).length;
    const focus = (r.focus_actor_ids || []).map(actorName).filter(Boolean);
    if (inside && !(focus.length && order.length >= 5)) { rec.internal_refs.push({ route_id: r.route_id, label: routeLabel(r), reason: 'scenes_inside_primary' }); audit.folded_internal++; continue; }
    if (focus.length && (outside >= 3 || order.length >= 5)) {
      rec.curated_perspectives.push({ route_id: r.route_id, label: routeLabel(r), focus, outside_scenes: outside, scene_count: order.length,
        note: '独立视角；' + order.length + ' 幕，其中 ' + outside + ' 幕不在主轴中' });
      continue;
    }
    rec.legacy_refs.push({ route_id: r.route_id, label: routeLabel(r), reason: focus.length ? 'short_fragment' : 'unfocused_extra', scene_count: order.length });
    audit.legacy++;
  }
  // Babel: keep exactly the five player entries the user approved.
  if (story.story_id === BABEL) {
    const keep = [], internal = [];
    for (const r of others) {
      const label = routeLabel(r);
      const hit = BABEL_KEEP.find(name => label.includes(name) || (r.focus_actor_ids || []).some(id => String(actorName(id) || '').includes(name)));
      const drop = BABEL_DROP.find(name => label.includes(name) || (r.focus_actor_ids || []).some(id => String(actorName(id) || '').includes(name)));
      if (hit && !keep.some(k => k.label === hit)) {
        keep.push({ route_id: r.route_id, label: hit, focus: [hit], outside_scenes: (r.ordered_scene_ids || []).filter(id => !primarySet.has(id)).length, scene_count: (r.ordered_scene_ids || []).length,
          note: '独立视角：' + hit + '；保留原文与因果，不另生成' });
      } else if (drop) {
        internal.push({ route_id: r.route_id, label: drop + '线', reason: 'merged_into_full' });
      } else {
        internal.push({ route_id: r.route_id, label, reason: 'duplicate_order' });
      }
    }
    keep.sort((x, y) => BABEL_KEEP.indexOf(x.label) - BABEL_KEEP.indexOf(y.label));
    rec.curated_perspectives = keep.slice(0, 4);
    rec.internal_refs = internal;
    rec.legacy_refs = [];
    rec.primary_label = '完整剧情';
    rec.approved_entry_count = 1 + rec.curated_perspectives.length;
    rec.rule = '用户明确：只保留完整、特蕾西娅、特雷西斯、博士、凯尔希五个入口';
  } else if (rec.curated_perspectives.length > CAP_PERSPECTIVES) {
    const extra = rec.curated_perspectives.slice(CAP_PERSPECTIVES);
    rec.curated_perspectives = rec.curated_perspectives.slice(0, CAP_PERSPECTIVES);
    for (const e of extra) rec.legacy_refs.push({ route_id: e.route_id, label: e.label, reason: 'beyond_default_cap', scene_count: e.scene_count });
  }
  if (rec.curated_perspectives.length) audit.perspectives += rec.curated_perspectives.length;
  display.stories[story.story_id] = rec;
  audit.stories++;
}
nav.route_display = display;

// ---------------------------------------------------------------------------
// 3. Arc layer (four main experience entries)
// ---------------------------------------------------------------------------
function groupEntries(groupId, excludeStoryIds) {
  const g = nav.groups.find(x => x.group_id === groupId);
  if (!g) return [];
  return (g.entry_ids || []).map(id => nav.entries.find(e => e.entry_id === id)).filter(Boolean)
    .filter(e => !(excludeStoryIds || []).includes(e.story_id))
    .sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0));
}

const SNOW = 'story_0f447c9b9b';
const snowEntry = nav.entries.find(e => e.story_id === SNOW);
const arcs = [];

function refOf(entry) {
  // Prefer the official game-order baseline when it exists (it is the continuous spine);
  // otherwise the longest route of the entry, then the default route.
  const candidates = (entry.route_ids || []).map(id => routeById.get(id)).filter(Boolean);
  const order = candidates.find(r => r.line_code === 'game_order');
  const longest = candidates.slice().sort((x, y) => (y.ordered_scene_ids || []).length - (x.ordered_scene_ids || []).length)[0];
  const route = order || longest || routeById.get(entry.default_route_id);
  const first = route && route.ordered_scene_ids && route.ordered_scene_ids[0];
  return {
    entry_id: entry.entry_id, story_id: entry.story_id,
    route_id: route ? route.route_id : null,
    first_scene_id: first || null,
    label: routeLabel(route),
    title: entry.display_title || entry.title,
    chapter_number: entry.chapter_number == null ? null : entry.chapter_number,
    scene_count: route ? route.ordered_scene_ids.length : entry.node_count || 0
  };
}

if (snowEntry) {
  // Snowfield is independent: keep the four locked perspectives inside its own arc.
  const sroutes = (snowEntry.route_ids || []).map(id => routeById.get(id)).filter(Boolean);
  const primary = routeById.get(snowEntry.default_route_id) || sroutes[0];
  const nameOf = r => r.display_label || routeLabel(r);
  arcs.push({
    arc_id: 'arc_snowfield', title: '雪原线 · 独立剧情', kind: 'memory_independent', order_version: 1,
    entry_ids: [snowEntry.entry_id],
    refs: [refOf(snowEntry)],
    perspectives: sroutes.map(r => ({ route_id: r.route_id, label: nameOf(r), scene_count: r.ordered_scene_ids.length })),
    primary_route_ref: primary ? primary.route_id : null,
    summary: '雪原线单独预览、单独进入、单独记录进度；不从整合运动中重复进入，也不复制可重复结算的剧情。',
    related_note: '整合运动·1–8 需要引用同一回忆时使用「关联回忆：雪原线」定位。'
  });
  // Snowfield must not stay inside the 1-8 chapter list.
  const g = nav.groups.find(x => x.group_id === 'main_01_08');
  if (g) g.entry_ids = g.entry_ids.filter(id => id !== snowEntry.entry_id);
}

const ARC_DEFS = [
  { arc_id: 'arc_main_01_08', group: 'main_01_08', title: '整合运动 · 1–8', summary: '从序章「黑暗时代」到第八章「怒号光明」，按现有官方顺序保底线连续推进；章节标记只用于定位，章末不结束篇章。' },
  { arc_id: 'arc_main_09_14', group: 'main_09_14', title: '伦蒂尼姆 · 9–14', summary: '第九章至第十四章作为一整段连续篇章，跨章衔接、摘要与进度一致。' },
  { arc_id: 'arc_main_15_17', group: 'main_15_17', title: '战后篇 · 15–17', summary: '第十五章至第十七章按现有资料顺序推进，作为战后连续篇章。' }
];
for (const def of ARC_DEFS) {
  const entries = groupEntries(def.group, [SNOW]);
  if (!entries.length) continue;
  const refs = entries.map(refOf);
  let scenes = 0; for (const r of refs) scenes += r.scene_count;
  arcs.push({
    arc_id: def.arc_id, title: def.title, kind: 'main', order_version: 1,
    entry_ids: entries.map(e => e.entry_id), refs,
    summary: def.summary,
    primary_route_ref: refs[0] && refs[0].route_id,
    scene_count: scenes,
    chapter_numbers: entries.map(e => e.chapter_number).filter(n => n != null)
  });
}
nav.arcs = arcs;
nav.view = { schema: 1, main: 'arcs', arc_order: arcs.map(a => a.arc_id), note: '主线只暴露雪原独立 + 三个连续篇章；旧单章数据仍供内部定位' };

// ---------------------------------------------------------------------------
// 4. Verify + write
// ---------------------------------------------------------------------------
const problems = [];
if (!nav.arcs || nav.arcs.length !== 4) problems.push('arcs != 4');
if (arcs[1] && arcs[1].refs.length < 5) problems.push('arc 1-8 too short');
const babel = display.stories[BABEL];
if (!babel) problems.push('babel missing');
else {
  const count = 1 + babel.curated_perspectives.length;
  if (count !== 5) problems.push('babel entries=' + count);
  const labels = [babel.primary_label, ...babel.curated_perspectives.map(p => p.label)];
  for (const l of labels) if (!/完整|特蕾西娅|特雷西斯|博士|凯尔希/.test(l)) problems.push('babel unexpected label ' + l);
}
for (const mv of COUNTRY_MOVES) {
  const g = nav.groups.find(x => x.group_id === mv.group);
  const e = nav.entries.find(x => x.story_id === mv.story);
  if (!g || !e || !g.entry_ids.includes(e.entry_id)) problems.push('country move failed ' + mv.story);
  const supp = (nav.supplementary || []).find(x => x.story_id === mv.story);
  if (!supp || !supp.catalog_hidden) problems.push('supplementary not hidden ' + mv.story);
}

const summary = { arcs: nav.arcs.length, arcRefs: nav.arcs.map(a => a.refs.length), stories: audit.stories, babel: babel && { primary: babel.primary_label, perspectives: babel.curated_perspectives.map(p => p.label), internal: babel.internal_refs.length }, moved: moved.filter(m => m.ok).length, problems };
console.log(JSON.stringify(summary, null, 1));
if (problems.length) { console.error('FAILED: ' + problems.join('; ')); process.exit(1); }
if (checkOnly) process.exit(0);

const out = JSON.stringify(d);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
fs.writeFileSync(DATA, out);
const rawSha = sha(Buffer.from(out));
const packedPath = path.join(ROOT, 'data', 'story_runtime.' + rawSha.slice(0, 16) + '.json.gz');
const gz = zlib.gzipSync(Buffer.from(out), { level: 9 });
fs.writeFileSync(packedPath, gz);

// data_version is a hash of the runtime-relevant projection (navigation included).
const D = require(path.join(ROOT, 'maintenance/runtime-src/core/data.js'));
const dataVersion = D.computeDataVersion(d);

const manifestPath = path.join(ROOT, 'data/data_manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
// Older packs stay on disk: they are the build inputs of earlier releases.
Object.assign(manifest, {
  bytes: Buffer.byteLength(out), sha256: rawSha, data_version: dataVersion,
  product_version: '1.9.7',
  generated_from: 'patch_1_9_7_data: arcs + route_display + country moves',
  note: 'Additive layers only: no story/route/scene/node ID was renamed or regenerated.',
  packed: { path: 'data/' + path.basename(packedPath), bytes: gz.length, sha256: sha(gz) }
});
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

const relPath = path.join(ROOT, 'release.json');
const rel = JSON.parse(fs.readFileSync(relPath, 'utf8'));
rel.data = { path: 'data/story_runtime.json', bytes: Buffer.byteLength(out), sha256: rawSha };
rel.packed_data = { path: manifest.packed.path, bytes: gz.length, sha256: manifest.packed.sha256 };
rel.data_version = dataVersion;
fs.writeFileSync(relPath, JSON.stringify(rel, null, 2) + '\n');
console.log(JSON.stringify({ written: true, bytes: Buffer.byteLength(out), packed: manifest.packed.path, data_version: dataVersion }, null, 1));
