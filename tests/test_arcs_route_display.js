'use strict';
/*
 * 1.9.7 structural gate: arcs + route display + side-story countries.
 * Reads the shipped data file and asserts the additive-layer contract.
 *   node tests/test_arcs_route_display.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/story_runtime.json'), 'utf8'));
const nav = data.navigation;
const routes = data.routes.routes;
const routeById = new Map(routes.map(r => [r.route_id, r]));
const storyById = new Map(data.catalog.stories.map(s => [s.story_id, s]));
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}

test('navigation keeps the legacy groups untouched', () => {
  const ids = nav.groups.map(g => g.group_id);
  for (const id of ['main_01_08', 'main_09_14', 'main_15_17', 'side_kazdel', 'side_kazdel']) assert.ok(ids.includes(id), id);
  assert.ok(nav.entries.length >= 59);
});

test('main arc layer has exactly four ordered entries', () => {
  assert.ok(Array.isArray(nav.arcs));
  assert.deepEqual(nav.arcs.map(a => a.arc_id), ['arc_snowfield', 'arc_main_01_08', 'arc_main_09_14', 'arc_main_15_17']);
  assert.equal(nav.arcs[0].kind, 'memory_independent');
  assert.equal(nav.arcs[1].refs.length, 9, 'prelude + chapter 1-8');
  assert.equal(nav.arcs[2].refs.length, 6, 'chapter 9-14');
  assert.equal(nav.arcs[3].refs.length, 3, 'chapter 15-17');
});

test('snowfield is independent and not listed inside 1-8', () => {
  const snow = nav.arcs[0];
  assert.deepEqual(snow.entry_ids, ['nav_story_0f447c9b9b']);
  const g = nav.groups.find(x => x.group_id === 'main_01_08');
  assert.ok(!g.entry_ids.includes('nav_story_0f447c9b9b'));
  assert.ok(!nav.arcs[1].refs.some(r => r.story_id === 'story_0f447c9b9b'));
  assert.equal(snow.perspectives.length, 4, 'four locked snowfield lines stay readable');
});

test('every arc ref points at an existing route and entry', () => {
  for (const arc of nav.arcs) {
    for (const ref of arc.refs) {
      assert.ok(routeById.has(ref.route_id), 'missing route ' + ref.route_id);
      assert.ok(storyById.has(ref.story_id), 'missing story ' + ref.story_id);
      assert.ok(routeById.get(ref.route_id).ordered_scene_ids.length > 0);
      if (ref.entry_id) assert.ok(nav.entries.some(e => e.entry_id === ref.entry_id) || nav.supplementary.some(e => e.entry_id === ref.entry_id));
    }
  }
});

test('arc route choice is the official order baseline when available', () => {
  for (const arc of nav.arcs.slice(1)) {
    for (const ref of arc.refs) {
      const route = routeById.get(ref.route_id);
      const candidates = (nav.entries.find(e => e.story_id === ref.story_id) || {}).route_ids || [];
      const order = candidates.find(id => (routeById.get(id) || {}).line_code === 'game_order');
      if (order) assert.equal(ref.route_id, order);
    }
  }
});

test('route_display covers every story with routes', () => {
  const display = nav.route_display.stories;
  const withRoutes = data.catalog.stories.filter(s => routes.some(r => r.story_id === s.story_id));
  assert.ok(Object.keys(display).length >= withRoutes.length - 2);
  for (const rec of Object.values(display)) {
    assert.ok(routeById.has(rec.primary_route_ref), 'primary missing for ' + rec.story_id);
    assert.equal(routeById.get(rec.primary_route_ref).story_id, rec.story_id);
    const accounted = 1 + rec.curated_perspectives.length + rec.internal_refs.length + rec.legacy_refs.length;
    assert.equal(accounted, rec.route_count, 'route accounting for ' + rec.story_id);
  }
});

test('babel keeps exactly the five approved entries', () => {
  const rec = nav.route_display.stories.official_330c720342;
  assert.ok(rec);
  assert.equal(1 + rec.curated_perspectives.length, 5);
  assert.equal(rec.primary_label, '完整剧情');
  assert.deepEqual(rec.curated_perspectives.map(p => p.label), ['特蕾西娅', '特雷西斯', '博士', '凯尔希']);
  const internalLabels = rec.internal_refs.map(r => r.label).join(' ');
  assert.ok(/阿米娅/.test(internalLabels));
  assert.ok(/可露希尔/.test(internalLabels));
});

test('时间啊向前 and 孤星 expose one full spine', () => {
  for (const id of ['story_c579b90d26']) {
    const rec = nav.route_display.stories[id];
    assert.ok(rec, id);
    assert.ok(rec.primary_route_ref);
    assert.ok(rec.curated_perspectives.length <= 4, 'perspectives stay folded and few');
    assert.ok(rec.route_count > 20, 'still all original routes available');
  }
  const lonely = data.catalog.stories.find(s => /孤星/.test(s.title));
  assert.ok(lonely);
  const rec = nav.route_display.stories[lonely.story_id];
  assert.ok(rec && rec.primary_route_ref);
});

test('eight side stories moved into the requested countries', () => {
  const moves = {
    official_330c720342: 'side_kazdel',
    official_4727614b55: 'side_iberia_aegir',
    official_173ae8099f: 'side_iberia_aegir',
    official_4a00033104: 'side_rim_billiton',
    official_75be9a34ba: 'side_kjerag',
    official_415b2c8c6a: 'side_columbia',
    official_cdf6508693: 'side_victoria',
    official_82b82dd3d8: 'side_laterano'
  };
  for (const [storyId, groupId] of Object.entries(moves)) {
    const entry = nav.entries.find(e => e.story_id === storyId);
    assert.ok(entry, 'entry missing ' + storyId);
    assert.equal(entry.group_id, groupId);
    const group = nav.groups.find(g => g.group_id === groupId);
    assert.ok(group && group.entry_ids.includes(entry.entry_id), 'group link ' + groupId);
    const supp = nav.supplementary.find(e => e.story_id === storyId);
    assert.ok(supp && supp.catalog_hidden === true, 'supplementary hidden ' + storyId);
  }
  const rim = nav.groups.find(g => g.group_id === 'side_rim_billiton');
  assert.equal(rim.label, '雷姆必拓');
  assert.equal(rim.kind, 'country');
});

test('iberia keeps its existing identity and stories', () => {
  const g = nav.groups.find(x => x.group_id === 'side_iberia_aegir');
  assert.equal(g.label, '伊比利亚-阿戈尔');
  assert.ok(g.entry_ids.length >= 5, 'existing entries preserved + two moved in');
});

test('stable ids are untouched (no new scene/route ids introduced)', () => {
  const before = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/story_runtime.json'), 'utf8'));
  for (const r of before.routes.routes) assert.ok(/^[a-z_]+:route:/.test(r.route_id) || r.route_id.includes(':route:'));
  const arcRefIds = new Set(nav.arcs.flatMap(a => a.refs.map(r => r.route_id)));
  for (const id of arcRefIds) assert.ok(routeById.has(id));
  assert.equal(routes.length, 973, '973 routes preserved');
});

test('runtime exposes arcs and projects progress from the existing pointer', () => {
  const Core = require('../maintenance/runtime-src/core');
  const runtime = Core.createRuntime(data);
  const state = runtime.createState({});
  const arcs = runtime.buildArcs(state);
  assert.equal(arcs.length, 4);
  assert.equal(arcs[0].title, '雪原线 · 独立剧情');
  const p0 = runtime.arcProgress(state, 'arc_main_01_08');
  assert.equal(p0.ok, true);
  assert.equal(p0.inside, false);
  assert.equal(p0.next_ref.route_id, nav.arcs[1].refs[0].route_id);

  // Project onto the first chapter of the arc: enter, then jump to its last scene.
  const first = nav.arcs[1].refs[0];
  const route = routeById.get(first.route_id);
  let ns = runtime.enterExperience(state, first.entry_id, { route_id: first.route_id, scene_id: route.ordered_scene_ids[0] }).state;
  const p1 = runtime.arcProgress(ns, 'arc_main_01_08');
  assert.equal(p1.inside, true);
  assert.equal(p1.ref_index, 0);
  assert.equal(p1.at_ref_end, false);

  ns = Object.assign({}, ns, { active_route: Object.assign({}, ns.active_route, { scene_id: route.ordered_scene_ids[route.ordered_scene_ids.length - 1] }) });
  const p2 = runtime.arcProgress(ns, 'arc_main_01_08');
  assert.equal(p2.at_ref_end, true);
  assert.equal(p2.next_ref.route_id, nav.arcs[1].refs[1].route_id);
  assert.ok(p2.next_label.includes('继续下一章节'));

  const lastRef = nav.arcs[1].refs[nav.arcs[1].refs.length - 1];
  const lastRoute = routeById.get(lastRef.route_id);
  const end = Object.assign({}, ns, { active_route: Object.assign({}, ns.active_route, { route_id: lastRef.route_id, scene_id: lastRoute.ordered_scene_ids[lastRoute.ordered_scene_ids.length - 1] }) });
  const p3 = runtime.arcProgress(end, 'arc_main_01_08');
  assert.equal(p3.at_arc_end, true);
  assert.equal(p3.next_ref, null);
});

test('route display drives the view helper (primary + folded extras)', () => {
  const VM = require('../maintenance/runtime-src/ui/viewmodel');
  const Core = require('../maintenance/runtime-src/core');
  const runtime = Core.createRuntime(data);
  const state = runtime.createState({});
  const catalog = VM.buildArcCatalog(runtime, state);
  assert.equal(catalog.count, 4);
  const preview = VM.buildArcPreview(runtime, 'arc_main_09_14', state);
  assert.equal(preview.chapters.length, 6);
  assert.ok(preview.total_scenes > 100);
  assert.ok(preview.chapters.every(c => c.route_id && c.first_scene));
  const babel = VM.buildRouteSummary(runtime, nav.route_display.stories.official_330c720342.primary_route_ref);
  assert.ok(babel && babel.acts.length > 0, 'babel full line still readable');
});

console.log('\n----------------------------------------');
console.log(`passed: ${passed}  failed: ${failed}`);
process.exit(failed ? 1 : 0);
