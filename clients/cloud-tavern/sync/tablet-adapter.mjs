const base = '/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/';
const worker = new Worker(base + 'client-worker.mjs?v=0.10.0', {type: 'module'});
const calls = new Map();
let sequence = 0;
let capabilities;
let available = true;
const sessions = new Map();
const tails = new Map();
let lastSession = null;
let exporting = false;
const nativeFetch = window.fetch.bind(window);
const status = document.createElement('div');
status.id = 'ark-tablet-sync';
status.style.cssText = 'background:#182a35;color:#fff;font:600 14px sans-serif;padding:6px 10px;border:1px solid #9bd0d0;border-radius:6px;max-width:100%;box-sizing:border-box;';
const message = document.createElement('span');
status.append(message);
const form = document.getElementById('send_form');
if (form) form.before(status);
else document.body.append(status);
function show(text) { message.textContent = text; }
show('正在连接存档同步');

function context() { return window.SillyTavern?.getContext?.() || {}; }
async function request(path, data) {
    if (path !== '/capabilities' && capabilities) {
        const identityResponse = await nativeFetch('/api/ark-app-sync/v1/capabilities', {
            headers: context().getRequestHeaders?.(), cache: 'no-store'
        });
        if (!identityResponse.ok || (await identityResponse.json()).user !== capabilities.user) {
            await call('identity', null, null);
            throw Object.assign(new Error('登录账号已改变，请重新打开页面'), {status: 401});
        }
    }
    const response = await nativeFetch('/api/ark-app-sync/v1' + path, {method: data ? 'POST' : 'GET',
        headers: context().getRequestHeaders?.(), cache: 'no-store', ...(data ? {body: JSON.stringify(data)} : {})});
    if (response.status === 404 && path.startsWith('/commits/')) return null;
    if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw Object.assign(new Error(response.status === 409 ? '存档存在版本冲突' : '存档同步失败'),
            {status: response.status, code: details.error});
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('请重新登录酒馆');
    return response.json();
}
worker.onmessage = async event => {
    if (event.data.network) {
        const network = event.data.network;
        try {
            const result = network.kind === 'status' ? await request('/commits/' + network.commitId) : await request('/commit', network.request);
            worker.postMessage({operation: 'network-result', payload: {id: network.id, result}});
        } catch (error) {
            worker.postMessage({operation: 'network-result', payload: {id: network.id, error: {message: error.message, status: error.status}}});
        }
        return;
    }
    const callback = calls.get(event.data.id);
    if (!callback) return;
    calls.delete(event.data.id);
    if (event.data.error) callback.reject(Object.assign(new Error(event.data.error.message), event.data.error));
    else callback.resolve(event.data.result);
};
worker.onerror = () => {
    for (const callback of calls.values()) callback.reject(new Error('本机存储未能启动'));
    calls.clear(); show('本机存储启动失败，刷新后重试');
};
function call(operation, session, payload) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
        calls.set(id, {resolve, reject}); worker.postMessage({id, operation, session, payload});
    });
}
const startup = request('/capabilities').then(async result => {
    capabilities = result;
    if (result.mode !== 'paired-writes') throw new Error('服务器尚未支持存档同步');
    await call('identity', null, [location.origin, result.user]);
    show('存档同步已连接');
}).catch(error => {
    if (error.status === 404) { available = false; show('当前站点使用云端直接保存'); return; }
    show(error.message); throw error;
});
startup.catch(() => {});

function currentSession() {
    const c = context();
    return {origin: location.origin, user: capabilities.user, avatar: c.characters?.[c.characterId]?.avatar,
        chat: String(c.getCurrentChatId?.() ?? c.chatId ?? '')};
}
async function prepare(session, expectedRevision) {
    const key = JSON.stringify(session);
    if (!sessions.has(key)) {
        const snapshot = await request('/snapshot', {session});
        if (expectedRevision && snapshot.chat_revision !== expectedRevision) {
            const local = await call('read', session);
            if (!local?.pending.length) throw Object.assign(new Error('聊天在读取期间已改变，请重新打开'), {status: 409});
        }
        await call('seed', session, snapshot);
        sessions.set(key, true);
    }
    return call('read', session);
}
async function flush(session) {
    show('存档同步中');
    try {
        await call('sync', session);
        const saved = await call('read', session);
        if (saved.pending.length) throw Object.assign(new Error('存档尚有待上传内容'),
            {status: saved.status === 'conflict' ? 409 : undefined});
        window.__ARK_WORLD_REVISIONS__?.remember(saved.binding, saved.book_revision);
        // Keep native revision-aware saves coherent with the same file.
        const native = await import('/scripts/ark-chat-revisions.js');
        native.rememberChatRevision(native.characterChatKey(session.avatar, session.chat),
            new Response('', {headers: {'X-Chat-Revision': saved.chat_revision}}));
        show('存档已同步');
        return saved;
    } catch (error) {
        show(error.status === 409 ? '存档冲突，本机内容已保留' : '本机已保存，等待同步');
        throw error;
    }
}

function serial(session, action) {
    const key = JSON.stringify(session);
    const previous = tails.get(key) || Promise.resolve();
    const task = previous.catch(() => {}).then(action);
    tails.set(key, task);
    task.finally(() => { if (tails.get(key) === task) tails.delete(key); }).catch(() => {});
    return task;
}
const staged = new Map();
window.__ARK_TABLET_SYNC__ = {
    enabled: true,
    async restoreRows(avatar, chat, cloudRows, expectedRevision) {
        await startup;
        if (!available) return cloudRows;
        if (!/^ARK-ChatLore-/.test(cloudRows[0]?.chat_metadata?.world_info || '')) return cloudRows;
        const session = {origin: location.origin, user: capabilities.user, avatar, chat};
        sessions.delete(JSON.stringify(session));
        const saved = await prepare(session, expectedRevision);
        if (!saved.pending.length) return cloudRows;
        lastSession = session;
        staged.set(JSON.stringify(session), saved.worldbook);
        show('已恢复本机待同步存档');
        return saved.rows;
    },
    async stageBook(name, book) {
        await startup;
        if (!available) return false;
        const session = currentSession();
        let saved;
        try { saved = await prepare(session); }
        catch (error) { if (error.status === 404 || error.status === 400) return false; throw error; }
        if (saved.binding !== name) throw new Error('专属世界书绑定已改变');
        staged.set(JSON.stringify(session), structuredClone(book));
        return true;
    },
    readStaged(name) {
        if (!capabilities) return null;
        const book = staged.get(JSON.stringify(currentSession()));
        return book && context().chatMetadata?.world_info === name ? structuredClone(book) : null;
    },
    async saveChat(body) {
        await startup;
        if (!available) return false;
        const session = currentSession();
        if (body.force || body.avatar_url !== session.avatar || body.file_name !== session.chat || context().groupId) return false;
        const binding = body.chat?.[0]?.chat_metadata?.world_info;
        if (!/^ARK-ChatLore-/.test(binding || '')) return false;
        // Capture before awaiting queued work or a chat switch.
        const captured = structuredClone(body);
        return serial(session, async () => {
            lastSession = session;
            let before;
            try { before = await prepare(session); }
            catch (error) {
                // A brand-new chat has no native file until its first save.
                // Let the existing revision-guarded creator establish it.
                if (error.status === 404 || error.code === 'dedicated_worldbook_required') return false;
                throw error;
            }
            const book = staged.get(JSON.stringify(session)) || before.worldbook;
            if (before.binding !== binding) throw new Error('当前聊天的专属世界书已改变');
            const rows = [{...before.rows[0], chat_metadata: captured.chat[0].chat_metadata}, ...captured.chat.slice(1)];
            await call('save', session, {expected_revision: before.local_revision,
                next: {binding, rows, worldbook: book}});
            staged.delete(JSON.stringify(session));
            show('本机已保存，等待同步');
            await flush(session);
            return true;
        });
    },
    async ensureCloudDurable() {
        await startup;
        if (!available) return;
        const session = currentSession();
        await tails.get(JSON.stringify(session))?.catch(() => {});
        if (!session.avatar || !session.chat || context().groupId) return;
        if (sessions.has(JSON.stringify(session))) await serial(session, () => flush(session));
    },
    async retry() {
        await startup;
        if (!available) return;
        const pending = await call('pending');
        const results = await Promise.allSettled(pending.filter(item => item.status !== 'conflict' && item.status !== 'authentication')
            .map(item => serial(item.session, () => flush(item.session))));
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
    },
    async exportLocal() {
        if (!lastSession || exporting) return;
        exporting = true;
        try {
            const snapshot = await call('read', lastSession);
            const {exportLocalSnapshot} = await import(base + 'export-local.mjs');
            show(await exportLocalSnapshot(snapshot, window.YtRestore, window.__ytRestoreToken,
                percent => show('准备本机导出 ' + percent + '%')));
        } finally { exporting = false; }
    },
    async fork() {
        if (!lastSession) return;
        const snapshot = await call('read', lastSession);
        const {commitId} = await import(base + 'changes.mjs');
        const created = await request('/fork', {commit_id: commitId(), session: lastSession,
            binding: snapshot.binding, local_snapshot: {rows: snapshot.rows, worldbook: snapshot.worldbook}});
        show('已另存聊天 ' + created.session.chat + '，可从聊天列表打开');
    }
};
for (const [label, action] of [['重试', 'retry'], ['导出本机', 'exportLocal'], ['另存', 'fork']]) {
    const button = document.createElement('button'); button.textContent = label;
    button.style.cssText = 'font:inherit;margin-left:8px;background:#fff;color:#162c38;border:1px solid #537b91;border-radius:4px;';
    button.onclick = () => window.__ARK_TABLET_SYNC__[action]().catch(error => show(error.message));
    status.append(button);
}
window.addEventListener('online', () => window.__ARK_TABLET_SYNC__.retry().catch(() => {}));
setInterval(() => {
    if (navigator.onLine) window.__ARK_TABLET_SYNC__.retry().catch(() => {});
}, 30000);
