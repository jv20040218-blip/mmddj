import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileBank, buildReference, sampleFromScene, installVoiceReferences, readStoryContext, REQUEST_MARKER, MAX_REFERENCE_BYTES } from '../voice_reference.mjs';

const raw = JSON.parse(readFileSync(new URL('../data/voice_references.json', import.meta.url)));
const bank = compileBank(raw);
const talulah = bank.actors.find(actor => actor.id === 'char_588');
const scene = '"阿丽娜": 今天还要出门吗？\n"塔露拉": 我要先把东西放下。\n"阿丽娜": 那我等你。';
function host(options = {}) {
    let current = 'A';
    const handlers = [];
    const context = { getCurrentChatId: () => current, eventTypes: { CHAT_COMPLETION_PROMPT_READY: 'ready' }, eventSource: { on: (_, fn) => handlers.push(fn) } };
    const root = { SillyTavern: { getContext: () => context }, console: { warn() {} } };
    const api = installVoiceReferences(root, { fetch: async () => ({ ok: true, json: async () => raw }), storyContext: () => null, ...options });
    return { root, api, handlers, switchChat: () => { current = 'B'; } };
}
const payload = () => ({ chat: [{ role: 'system', content: REQUEST_MARKER }, { role: 'user', content: '我对塔露拉说，先等一下。' }] });

test('free chat resolves Chinese names and shape suffixes without a separate lorebook', () => {
    for (const text of ['我对塔露拉说，先等一下。', '塔露拉（斗士）', '塔露拉(斗士)']) assert(buildReference(bank, [text]).actors.includes('char_588'));
});
test('single-character names and W do not match ordinary words', () => {
    assert(!buildReference(bank, ['今年和明年都有活动。WOW Windows']).actors.includes('char_405'));
    assert(buildReference(bank, ['年，你好。']).actors.includes('char_405'));
    assert(buildReference(bank, ['我对W说，等一下。']).actors.includes('char_35'));
    assert(!buildReference(bank, ['WOW Windows']).actors.includes('char_35'));
});
test('only the latest eight messages are scanned and custom characters get no substitute identity', () => {
    assert.deepEqual(buildReference(bank, ['塔露拉', ...Array(8).fill('新人物爱理正在等候。')]).actors, []);
});
test('scene samples retain adjacent original speech and exclude node summaries', () => {
    assert.equal(sampleFromScene(talulah, '剧情节点SS1\n'+scene), scene);
    assert.equal(sampleFromScene(talulah, '剧情节点SS1\n塔露拉和阿丽娜正在聊天。'), '');
});
test('story mode uses current source and form instead of a free-chat future sample', () => {
    const result = buildReference(bank, ['塔露拉'], { actorIds: ['char_588'], forms: { char_588: '斗士' }, text: scene, readTexts: [] });
    assert.match(result.text, /当前形态 斗士/);
    assert(result.text.includes(scene));
    assert(!result.text.includes(talulah.sample));
    assert.equal(result.mode, 'story');
});
test('missing story text never falls back to an arbitrary chapter', () => {
    assert.deepEqual(buildReference(bank, ['塔露拉'], { actorIds: ['char_588'], text: '', readTexts: [] }).actors, []);
});
test('an explicitly read source can supply a missing current-scene exchange', () => {
    assert.deepEqual(buildReference(bank, [], { actorIds: ['char_588'], text: '', readTexts: [scene] }).actors, ['char_588']);
});
test('reference budget and character cap hold even when all names are mentioned', () => {
    const result = buildReference(bank, [bank.actors.map(actor => actor.name).join('，')]);
    assert(result.actors.length <= 8);
    assert(result.bytes <= MAX_REFERENCE_BYTES);
    assert.match(result.text, /非角色发言/);
    assert.match(result.text, /记忆总结/);
});
test('other presets produce no mutation and repeated installation adds one handler', async () => {
    const f = host(); const data = { chat: [{ role: 'user', content: '塔露拉' }] };
    const before = JSON.stringify(data); await f.api.onPrompt(data);
    assert.equal(JSON.stringify(data), before);
    assert.equal(installVoiceReferences(f.root), f.api);
    assert.equal(f.handlers.length, 1);
});
test('hook edits the original outbound array once, preserving the final user message', async () => {
    const f = host(); const data = payload(); const original = data.chat;
    await f.api.onPrompt(data); await f.api.onPrompt(data);
    assert.equal(data.chat, original);
    assert.equal(data.chat.filter(message => message.content.startsWith('<ark_voice_reference>')).length, 1);
    assert.equal(data.chat.at(-1).role, 'user');
    assert(!data.chat.some(message => message.content.includes(REQUEST_MARKER)));
});
test('network failure preserves the user request and a later request retries', async () => {
    let success = false;
    const f = host({ fetch: async () => { if (!success) throw Error('offline'); return { ok: true, json: async () => raw }; } });
    await new Promise(resolve => setImmediate(resolve));
    const first = payload(); await f.api.onPrompt(first);
    assert.equal(first.chat.at(-1).role, 'user'); assert.equal(first.chat.length, 2);
    success = true; const second = payload(); await f.api.onPrompt(second);
    assert.equal(second.chat.length, 3);
});
test('switching chat during loading discards the stale reference', async () => {
    let release;
    const f = host({ fetch: () => new Promise(resolve => { release = resolve; }) });
    const data = payload(); const pending = f.api.onPrompt(data);
    f.switchChat(); release({ ok: true, json: async () => raw }); await pending;
    assert.equal(data.chat.length, 2);
});
test('runtime lookup ignores another chat and only retrieves past read nodes', () => {
    const state = { chat_id: 'A', active_route: { scene_id: 'now', route_id: 'r' }, actor_scene_states: { char_588: { actor_id: 'char_588', label: '斗士' } }, corpus_progress: { r: { read: { 'past#0': 1, 'future#0': 1 } } } };
    const runtime = { data: { actorById: { char_588: { canonical_name: '塔露拉' } }, sceneById: { now: { focus_actor_ids: ['char_588'] } }, routeById: { r: { ordered_scene_ids: ['past', 'now', 'future'] } } }, corpusNodeForScene: id => ({ node_id: id }), corpusFullText: id => ({ text: id === 'now' ? scene : id }) };
    const root = { __ARK_STORY_SINGLETON__: { runtime, adapter: { getState: () => state } } };
    assert.equal(readStoryContext(root, { getCurrentChatId: () => 'B' }), null);
    const result = readStoryContext(root, { getCurrentChatId: () => 'A' });
    assert.deepEqual(result.readTexts, ['past']);
    assert.equal(result.forms.char_588, '斗士');
    assert.deepEqual(state.corpus_progress.r.read, { 'past#0': 1, 'future#0': 1 });
});

test('the shipped story runtime supplies the real current-scene text envelope', async () => {
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const core = require('../maintenance/runtime-src/core/index.js');
    const data = JSON.parse(readFileSync(new URL('../data/story_runtime.json', import.meta.url)));
    const runtime = core.createRuntime(data);
    const node = runtime.corpusNodeById('story_0f447c9b9b:SS1');
    const sceneId = node.scene_id;
    const route = runtime.data.routes.find(value => value.ordered_scene_ids.includes(sceneId));
    assert(route);
    const state = { chat_id: 'real-fixture', active_route: { scene_id: sceneId, route_id: route.route_id }, actor_scene_states: { char_588: { actor_id: 'char_588', label: '斗士' } }, corpus_progress: {} };
    const root = { __ARK_STORY_SINGLETON__: { runtime, adapter: { getState: () => state } } };
    const context = readStoryContext(root, { getCurrentChatId: () => 'real-fixture' });
    assert.equal(context.text, runtime.corpusFullText(node.node_id).text);
    const result = buildReference(bank, ['塔露拉'], context);
    assert(result.actors.includes('char_588'));
    assert(result.text.includes('当前形态 斗士'));
    assert.equal(result.mode, 'story');
});
