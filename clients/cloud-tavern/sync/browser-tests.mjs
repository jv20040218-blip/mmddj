import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const server = http.createServer((request, response) => {
    const name = request.url.slice(1);
    if (!['client-store.mjs', 'changes.mjs', 'client-worker.mjs'].includes(name)) {
        response.setHeader('Content-Type', 'text/html'); response.end('<title>本地存档测试</title>'); return;
    }
    response.setHeader('Content-Type', 'text/javascript');
    response.end(fs.readFileSync(path.join(root, name)));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    browser = await chromium.launch({executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true});
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const results = await page.evaluate(async () => {
        const {openLocalStore, syncSession} = await import('/client-store.mjs');
        const {prepareChanges, sha256} = await import('/changes.mjs');
        const results = [];
        function check(condition, name) { if (!condition) throw new Error(name); results.push(name); }
        const session = {origin: location.origin, user: '用户甲', avatar: 'ark.png', chat: '雪原存档'};
        let store = await openLocalStore('test-' + Date.now());
        const initial = {binding: 'ARK-ChatLore-test-1', chat_revision: 'c0', book_revision: 'b0', rows: [
            {chat_metadata: {world_info: 'ARK-ChatLore-test-1', integrity: 'unchanged', variables: {ark_story_v2: {}}}},
            {mes: '75楼AI', is_user: false, swipe_id: 1, swipes: ['旧稿', '75楼AI'], extra: {unknown: [1, 2, 3]}}
        ], worldbook: {ark_chat_scope: JSON.stringify(['ark.png', '雪原存档']), entries: {
            4: {uid: 4, content: '塔露拉基础资料', extension_data: {pending: [{floor: 75, text: '清理黑蛇'}], active: []}}
        }}};
        await store.seed(session, initial);
        const saved = await store.read(session);
        check(JSON.stringify(saved.rows) === JSON.stringify(initial.rows), '未知字段、备选回复完整落盘');
        const next = structuredClone(saved);
        next.rows.push({mes: '77楼AI', is_user: false});
        next.worldbook.entries[4].extension_data.active.push(next.worldbook.entries[4].extension_data.pending.pop());
        const change = prepareChanges(saved, next);
        const acknowledgement = await store.save(session, 0, next, change);
        check(acknowledgement.durability === 'local', '仅事务完成后确认本机保存');
        let current = await store.read(session);
        check(current.pending.length === 1 && current.rows.length === 3 && current.worldbook.entries[4].extension_data.active.length === 1,
            '聊天与本轮记忆同事务写入');
        await store.seed(session, initial);
        check((await store.read(session)).rows.length === 3, '云端旧快照不能覆盖待上传数据');
        store.close(); store = await openLocalStore(store.db.name);
        check((await store.read(session)).pending[0] === acknowledgement.commit_id, '重新打开保留上传队列');
        const frozen = await store.freezeNext(session);
        await store.mark(session, 'offline');
        check(JSON.stringify((await store.freezeNext(session)).request) === JSON.stringify(frozen.request), '网络重试保持提交内容及编号');
        const receipt = {committed: true, commit_id: frozen.id, binding: initial.binding, chat_revision: 'c1', book_revision: 'b1'};
        let commits = 0, statusCalls = 0;
        await syncSession(store, session, {status: async () => {statusCalls++; return receipt;}, commit: async () => {commits++;}},
            () => [session.origin, session.user]);
        check(statusCalls === 1 && commits === 0 && (await store.read(session)).status === 'synced', '丢失回执先查结果避免重写');
        await store.acknowledge(session, frozen.id, receipt);
        check((await store.read(session)).synced_revision === 1, '重复回执可安全处理');
        current = await store.read(session);
        const deleted = structuredClone(current);
        deleted.rows.pop();
        deleted.worldbook.entries[4].extension_data.pending.push(deleted.worldbook.entries[4].extension_data.active.pop());
        await store.save(session, 1, deleted, prepareChanges(current, deleted));
        current = await store.read(session);
        check(current.rows.length === 2 && current.worldbook.entries[4].extension_data.active.length === 0 &&
            current.worldbook.entries[4].extension_data.pending[0].floor === 75, '删除77楼同步保留75楼待生效记忆');
        await assertReject(() => store.save(session, 1, deleted, prepareChanges(current, deleted)));
        check((await store.read(session)).local_revision === 2, '旧本机版本保存失败且队列不变');
        await syncSession(store, session, {status: async () => {throw Error('must not upload');}}, () => [session.origin, '用户乙']);
        check((await store.read(session)).pending.length === 1, '切账号不上传其他账号待传内容');
        check((await store.readPage(session, 1, 40)).length === 1, '按楼层读取局部页面');
        const second = structuredClone(current);
        second.rows.push({mes: '新77楼', is_user: false});
        await store.save(session, 2, second, prepareChanges(current, second));
        const firstJob = await store.freezeNext(session);
        await store.acknowledge(session, firstJob.id, {...receipt, commit_id: firstJob.id, chat_revision: 'c2', book_revision: 'b2'});
        check((await store.freezeNext(session)).request.expected_book_revision === 'b2', '第二项沿用第一项的新世界书版本');
        const other = {...session, chat: '另一存档'};
        await store.seed(other, initial);
        check((await store.read(other)).pending.length === 0, '不同存档的上传队列独立');
        check(sha256(new TextEncoder().encode('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'HTTP兼容SHA256结果正确');
        const worker = new Worker('/client-worker.mjs', {type: 'module'});
        let sequence = 0;
        const waiting = new Map();
        worker.onmessage = event => {
            const pending = waiting.get(event.data.id);
            waiting.delete(event.data.id);
            if (!pending) return;
            if (event.data.error) pending.reject(new Error(event.data.error.message));
            else pending.resolve(event.data.result);
        };
        function call(operation, payload) {
            const id = ++sequence;
            return new Promise((resolve, reject) => {
                waiting.set(id, {resolve, reject});
                worker.postMessage({id, operation, session, payload});
            });
        }
        check(await call('identity', [session.origin, session.user]), '后台线程启动期间的请求正确响应');
        await call('seed', initial);
        check((await call('page', {start: 1, limit: 40}))[0].mes === '75楼AI', '后台线程可读取本机楼层');
        worker.terminate();
        store.close();
        return results;
        async function assertReject(action) { try {await action();} catch {return;} throw Error('expected failure'); }
    });
    assert(results.length >= 14);
    console.log(JSON.stringify({passed: results.length, checks: results}, null, 2));
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
