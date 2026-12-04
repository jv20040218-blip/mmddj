// Ephemeral original-dialogue references. No chat, lore or generation-state writes.
export const REQUEST_MARKER = '<ark_voice_plugin v="1"/>';
export const REFERENCE_START = '<ark_voice_reference>';
export const REFERENCE_END = '</ark_voice_reference>';
export const MAX_REFERENCE_BYTES = 9000;
const VERSION = '1.0.1';
const encoder = new TextEncoder();
const bytes = text => encoder.encode(text).length;

export function compileBank(raw) {
    if (raw?.schema !== 1 || !Array.isArray(raw.actors)) throw Error('Invalid voice reference data');
    return {
        general: (raw.general || []).filter(text => typeof text === 'string'),
        actors: raw.actors.map(actor => ({
            ...actor,
            matchers: actor.patterns.map(pattern => new RegExp(pattern, 'u')),
        })),
    };
}

function dialogue(line) {
    const match = /^\s*(?:"([^"\n]{1,40})"\s*[:：]\s*|([^：\n]{1,35})：\s*)(.+)$/.exec(line);
    if (!match) return null;
    const name = (match[1] || match[2]).trim().replace(/[？?]+$/, '');
    if (/剧情|节点|参考|时间|注意|场景|[。，！；]/.test(name)) return null;
    return { name, text: match[3], line };
}

export function sampleFromScene(actor, source) {
    const lines = String(source || '').split(/\r?\n/);
    const aliases = new Set([actor.name, ...(actor.aliases || [])]);
    for (let index = 0; index < lines.length; index++) {
        const current = dialogue(lines[index]);
        if (!current || !aliases.has(current.name)) continue;
        for (const start of [Math.max(0, index - 1), index]) {
            const block = lines.slice(start, start + 3);
            const parsed = block.map(dialogue);
            if (block.length !== 3 || parsed.some(line => !line)) continue;
            if (!parsed.some(line => aliases.has(line.name))) continue;
            if (new Set(parsed.map(line => line.name)).size < 2) continue;
            if (parsed.some(line => /阁下|在下|鄙人|小生|老夫|汝等|尔等|打尖|店小二/.test(line.text))) continue;
            const text = block.join('\n');
            if (bytes(text) <= 1500) return text;
        }
    }
    return '';
}

export function buildReference(bank, recent, story = null) {
    const plain = recent.slice(-8).map(text => String(text).slice(-2048)).join('\n');
    let candidates;
    if (story) {
        const cast = new Set(story.actorIds || []);
        candidates = bank.actors.filter(actor => cast.has(actor.id));
    } else {
        candidates = bank.actors.filter(actor => actor.matchers.some(regex => regex.test(plain)));
        candidates.sort((a, b) => {
            const at = actor => Math.max(-1, ...actor.aliases.map(name => plain.lastIndexOf(name)));
            return at(b) - at(a);
        });
    }
    const header = REFERENCE_START + '\n'
        + '【原文蒸馏特征】人物按各自所知与关系接话。可以质疑、回避、打断或沉默。'
        + '对白通常短而连续，必要的证据、推断和回忆允许完整长句。旁白跟随一个观察对象，写它如何变化。'
        + '统计的中位数不作为限字令。新写文字禁绝古语和古装评书的句架。\n'
        + '【非角色发言】旁白、环境、动作、过渡、摘要、状态说明和记忆总结，统一用标准当代书面汉语，'
        + '避免口头讲述、古装腔和给人物下评语。各栏原有格式与字数限制继续有效。'
        + '角色原话保留人物分寸；玩家引号只转述玩家已经输入的内容。\n'
        + '【原句用途】以下只供借鉴表达与应答。人名、物品、经历不移植到本轮。'
        + '人物当前形态、性格与事实按本档资料；同名参考不覆盖已建立的独立条目。\n';
    let body = header;
    for (const text of bank.general) {
        const block = '〔通用书面与接话参考〕\n' + text + '\n';
        if (bytes(body + block + REFERENCE_END) > MAX_REFERENCE_BYTES) break;
        body += block;
    }
    const actors = [];
    for (const actor of candidates) {
        if (actors.length >= 8) break;
        // In story mode, never fall back to a sample from an unread chapter.
        let sample = story ? sampleFromScene(actor, story.text) : actor.sample;
        if (story && !sample) {
            for (const source of story.readTexts || []) {
                sample = sampleFromScene(actor, source);
                if (sample) break;
            }
        }
        if (!sample) continue;
        const form = story?.forms?.[actor.id];
        const block = '〔' + actor.name + '｜' + actor.id
            + (form ? '｜当前形态 ' + String(form).slice(0, 60) : '') + '〕\n' + sample + '\n';
        if (bytes(body + block + REFERENCE_END) > MAX_REFERENCE_BYTES) continue;
        body += block;
        actors.push(actor.id);
    }
    return { text: body + REFERENCE_END, actors, mode: story ? 'story' : 'free', bytes: bytes(body + REFERENCE_END) };
}

export function readStoryContext(root, context) {
    const chatId = context.getCurrentChatId?.();
    if (!chatId) return null;
    const surfaces = [root];
    for (const frame of root.document?.querySelectorAll('iframe') || []) {
        try { if (frame.contentWindow) surfaces.push(frame.contentWindow); } catch (_) { /* Cross-origin frame. */ }
    }
    for (const surface of surfaces) {
        try {
            const singleton = surface.__ARK_STORY_SINGLETON__;
            const state = singleton?.adapter?.getState?.();
            if (!state || String(state.chat_id) !== String(chatId) || !state.active_route) continue;
            const runtime = singleton.runtime;
            const node = runtime?.corpusNodeForScene?.(state.active_route.scene_id);
            const full = node && runtime.corpusFullText(node.node_id);
            const text = typeof full === 'string' ? full : full?.text;
            // An active story with unavailable source must not use global future samples.
            if (!node || typeof text !== 'string') return { actorIds: [], text: '', forms: {}, readTexts: [] };
            const scene = runtime.data?.sceneById?.[state.active_route.scene_id];
            const actorIds = new Set(scene?.focus_actor_ids || []);
            for (const actor of Object.values(state.actor_scene_states || {})) {
                const descriptor = runtime.data?.actorById?.[actor.actor_id];
                const names = [descriptor?.canonical_name, ...(descriptor?.aliases || [])].filter(Boolean);
                if (names.some(name => text.includes(name))) actorIds.add(actor.actor_id);
            }
            const forms = Object.fromEntries(Object.entries(state.actor_scene_states || {}).map(([id, actor]) => [id, actor.label]));
            const readTexts = [];
            const route = runtime.data?.routeById?.[state.active_route.route_id];
            const order = route?.ordered_scene_ids || [];
            const current = order.indexOf(state.active_route.scene_id);
            const read = state.corpus_progress?.[state.active_route.route_id]?.read || {};
            for (let index = current - 1; index >= 0 && readTexts.length < 3; index--) {
                const previous = runtime.corpusNodeForScene(order[index]);
                if (!previous || !Object.keys(read).some(key => key.startsWith(previous.node_id + '#'))) continue;
                const fullPrevious = runtime.corpusFullText(previous.node_id);
                const previousText = typeof fullPrevious === 'string' ? fullPrevious : fullPrevious?.text;
                if (typeof previousText === 'string') readTexts.push(previousText);
            }
            return { actorIds: [...actorIds], text, forms, readTexts };
        } catch (_) { /* Ignore stale or inaccessible runtimes. */ }
    }
    return null;
}

function contentText(message) {
    if (typeof message?.content === 'string') return message.content;
    return Array.isArray(message?.content)
        ? message.content.filter(part => part.type === 'text').map(part => part.text || '').join('\n') : '';
}

function removeMarker(message) {
    if (typeof message.content === 'string') message.content = message.content.replaceAll(REQUEST_MARKER, '');
    else if (Array.isArray(message.content)) {
        for (const part of message.content) if (part.type === 'text') part.text = String(part.text || '').replaceAll(REQUEST_MARKER, '');
    }
}

export function installVoiceReferences(root, options = {}) {
    if (root.__ARK_VOICE_REFERENCE__) return root.__ARK_VOICE_REFERENCE__;
    const context = root.SillyTavern?.getContext?.();
    const events = context?.eventSource;
    const event = (context?.eventTypes || context?.event_types)?.CHAT_COMPLETION_PROMPT_READY;
    if (!events?.on || !event) return null;
    let bankPromise;
    const load = () => {
        if (!bankPromise) {
            bankPromise = (async () => {
                const response = await (options.fetch || root.fetch.bind(root))(
                    new URL('data/voice_references.json?v=' + VERSION, import.meta.url),
                    { signal: AbortSignal.timeout(2500) },
                );
                if (!response.ok) throw Error('Voice reference HTTP ' + response.status);
                return compileBank(await response.json());
            })().catch(error => { bankPromise = null; throw error; });
        }
        return bankPromise;
    };
    const api = { version: VERSION, last: null };
    async function onPrompt(payload) {
        if (!Array.isArray(payload?.chat)) return;
        const messages = payload.chat;
        const enabled = messages.some(message => message.role === 'system' && contentText(message).includes(REQUEST_MARKER));
        if (!enabled) return;
        const ctx = root.SillyTavern.getContext();
        const chatId = ctx.getCurrentChatId?.();
        for (const message of messages) if (message.role === 'system') removeMarker(message);
        try {
            const bank = await load();
            if (root.SillyTavern.getContext().getCurrentChatId?.() !== chatId) return;
            // Never inspect the full archive or edit the underlying chat records.
            const recent = messages.filter(message => ['user', 'assistant'].includes(message.role)).slice(-8).map(contentText);
            const story = (options.storyContext || readStoryContext)(root, ctx);
            const result = buildReference(bank, recent, story);
            const already = messages.find(message => message.role === 'system' && contentText(message).startsWith(REFERENCE_START));
            if (already) already.content = result.text;
            else {
                let at = messages.findLastIndex(message => message.role === 'user');
                if (at < 0) at = messages.length;
                messages.splice(at, 0, { role: 'system', content: result.text });
            }
            api.last = { mode: result.mode, actors: result.actors, bytes: result.bytes };
        } catch (error) {
            api.last = { error: 'reference_unavailable' };
            root.console?.warn?.('[ARK_VOICE] 原句参考暂不可用，继续正常生成', error?.message);
        }
    }
    events.on(event, onPrompt);
    api.onPrompt = onPrompt;
    root.__ARK_VOICE_REFERENCE__ = api;
    // Warm once without blocking the extension, and allow recovery on the next request.
    load().catch(() => {});
    return api;
}
