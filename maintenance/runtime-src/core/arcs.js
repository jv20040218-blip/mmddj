// 篇章聚合层：把既有的章（story/entry）接成连续体验单位。
// 只引用原 story_id / route_id / scene_id，不新增节点、不改写正文、不重排旧路线。
// 雪原线独立成篇章，不进入整合运动·1–8 的 ordered refs。
'use strict';

function navOf(data) { return data.navigation || null; }

function arcList(data) {
  const nav = navOf(data);
  return (nav && Array.isArray(nav.arcs)) ? nav.arcs : [];
}

function arcById(data, arcId) {
  return arcList(data).find(a => a.arc_id === arcId) || null;
}

function refsOf(data, arc) {
  if (!arc || !Array.isArray(arc.refs)) return [];
  return arc.refs.map(ref => {
    const route = data.routeById[ref.route_id] || null;
    const scenes = route ? (route.ordered_scene_ids || []) : [];
    return {
      entry_id: ref.entry_id || null,
      story_id: ref.story_id,
      route_id: ref.route_id,
      title: ref.title || (data.storyById[ref.story_id] || {}).title || ref.story_id,
      chapter_number: ref.chapter_number == null ? null : ref.chapter_number,
      scene_count: scenes.length,
      scenes,
      first_scene_id: ref.first_scene_id || scenes[0] || null,
      label: ref.label || null
    };
  }).filter(r => r.route_id);
}

// 当前节点属于哪个篇章、哪一段。
function arcForRoute(data, routeId) {
  for (const arc of arcList(data)) {
    const refs = refsOf(data, arc);
    const index = refs.findIndex(r => r.route_id === routeId);
    if (index >= 0) return { arc, refs, ref_index: index, ref: refs[index] };
  }
  return null;
}

// 篇章进度：完全由既有节点指针推导，不新增可漂移的第二份进度。
function arcProgress(state, data, arcId) {
  const arc = arcById(data, arcId);
  if (!arc) return { ok: false, reason: 'unknown_arc' };
  const refs = refsOf(data, arc);
  const active = state && state.active_route;
  const hit = active ? refs.findIndex(r => r.route_id === active.route_id) : -1;
  if (hit < 0) {
    return { ok: true, arc_id: arc.arc_id, inside: false, refs: refs.length, ref_index: null,
      total_scenes: refs.reduce((n, r) => n + r.scene_count, 0), label: '未进入', next_ref: refs[0] || null };
  }
  const ref = refs[hit];
  const sceneIndex = ref.scenes.indexOf(active.scene_id);
  const atRefEnd = sceneIndex >= 0 && sceneIndex === ref.scene_count - 1;
  const nextRef = refs[hit + 1] || null;
  return {
    ok: true, arc_id: arc.arc_id, inside: true,
    refs: refs.length, ref_index: hit, ref,
    scene_index: sceneIndex, scene_count: ref.scene_count,
    at_ref_end: atRefEnd, at_arc_end: atRefEnd && !nextRef,
    next_ref: atRefEnd ? nextRef : null,
    label: '第' + (hit + 1) + ' / ' + refs.length + ' 章 · 第' + (sceneIndex + 1) + ' / ' + ref.scene_count + ' 幕',
    next_label: nextRef ? '继续下一章节：' + nextRef.title : null
  };
}

// 用活动指针给篇章卡片做摘要（不进入也能看到进度）。
function arcSummary(state, data, arc) {
  const refs = refsOf(data, arc);
  const active = state && state.active_route;
  const hit = active ? refs.findIndex(r => r.route_id === active.route_id) : -1;
  const prog = state && state.experience_progress ? Object.values(state.experience_progress) : [];
  const finished = refs.filter(ref => {
    const ep = prog.find(x => x && x.entry_id === ref.entry_id);
    return !!(ep && ep.finished);
  }).length;
  return {
    arc_id: arc.arc_id, title: arc.title, kind: arc.kind || 'main',
    summary: arc.summary || '', refs: refs.length, total_scenes: refs.reduce((n, r) => n + r.scene_count, 0),
    chapter_numbers: refs.map(r => r.chapter_number).filter(n => n != null),
    active: hit >= 0, ref_index: hit >= 0 ? hit : null,
    finished_refs: finished,
    progress_label: hit >= 0 ? '正在第 ' + (hit + 1) + ' / ' + refs.length + ' 章' : (finished ? '已完成 ' + finished + ' / ' + refs.length + ' 章' : '未进入'),
    perspectives: Array.isArray(arc.perspectives) ? arc.perspectives : []
  };
}

// 本篇之外的下一条（篇章内）：只在章末提供，不抢玩家当前节点。
function nextRef(state, data, arcId) {
  const p = arcProgress(state, data, arcId);
  return p.ok && p.next_ref ? p.next_ref : null;
}

const api = { arcList, arcById, refsOf, arcForRoute, arcProgress, arcSummary, nextRef };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') { globalThis.__ARK_CORE_ARCS__ = api; }
