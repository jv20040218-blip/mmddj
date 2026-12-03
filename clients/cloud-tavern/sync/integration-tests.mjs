import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
import {createSyncStore} from './server-store.mjs';

const source = path.dirname(fileURLToPath(import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-tablet-integration-'));
const dirs = {root: temp, chats: path.join(temp, 'chats'), worlds: path.join(temp, 'worlds')};
fs.mkdirSync(path.join(dirs.chats, 'ark'), {recursive: true}); fs.mkdirSync(dirs.worlds);
const binding = 'ARK-ChatLore-tablet-test';
const metadata = {world_info: binding, integrity: 'original', variables: {ark_story_v2: {book: binding, lore_mode: 'clone'}}};
const chatFile = path.join(dirs.chats, 'ark', 'test.jsonl');
const bookFile = path.join(dirs.worlds, binding + '.json');
fs.writeFileSync(chatFile, [{chat_metadata: metadata, create_date: 'preserved'}, {mes: '开篇', extra: {unknown: true}}].map(row => JSON.stringify(row)).join('\n'));
fs.writeFileSync(bookFile, JSON.stringify({ark_chat_scope: JSON.stringify(['ark.png', 'test']), ark_schema: 2, entries: {4: {uid: 4, content: '原资料'}}}));
const store = createSyncStore(dirs, {permitWrites: true});
let offline = false;
const routes = new Map();
const middleware = [];
const fakeApp = {use(prefix, handler) {middleware.push(handler);}, get(url, handler) {routes.set('GET ' + url, handler);}, post(url, handler) {routes.set('POST ' + url, handler);}};
const {installTabletSync} = await import('./server-router.mjs');
installTabletSync(fakeApp, {permitWrites: true});
const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/') {
        response.setHeader('Content-Type', 'text/html');
        response.end('<title>端到端存档测试</title>'); return;
    }
    const prefix = '/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/';
    if (url.pathname.startsWith(prefix)) {
        const file = path.join(source, path.basename(url.pathname));
        response.setHeader('Content-Type', 'text/javascript'); response.end(fs.readFileSync(file)); return;
    }
    if (url.pathname.endsWith('/data/base_worldbook.json')) {
        response.setHeader('Content-Type', 'application/json'); response.end('{"entries":{}}'); return;
    }
    if (url.pathname === '/scripts/ark-chat-revisions.js') {
        response.setHeader('Content-Type', 'text/javascript'); response.end('export const characterChatKey=(a,b)=>[a,b];export function rememberChatRevision(){}'); return;
    }
    if (url.pathname === '/scripts/ark-tablet-parse.mjs') {
        response.setHeader('Content-Type', 'text/javascript'); response.end(fs.readFileSync(path.join(source, 'parse-client.mjs'))); return;
    }
    if (url.pathname === '/api/worldinfo/get') {
        for await (const chunk of request) {};
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify(store.snapshot({avatar: 'ark.png', chat: 'test'}).worldbook)); return;
    }
    if (url.pathname.startsWith('/api/ark-app-sync/v1')) {
        if (offline && url.pathname.endsWith('/commit')) {response.writeHead(503); response.end('{}'); return;}
        let bytes = ''; for await (const chunk of request) bytes += chunk;
        request.body = bytes ? JSON.parse(bytes) : {};
        request.user = {directories: dirs, profile: {handle: 'test-user'}};
        request.params = {};
        let handler = routes.get(request.method + ' ' + url.pathname);
        if (!handler && url.pathname.includes('/commits/')) {
            request.params.id = url.pathname.split('/').at(-1);
            handler = routes.get('GET /api/ark-app-sync/v1/commits/:id');
        }
        response.set = (key, value) => {response.setHeader(key, value); return response;};
        response.status = code => {response.statusCode = code; return response;};
        response.json = value => {response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(value));};
        middleware[0](request, response, () => handler(request, response)); return;
    }
    response.writeHead(404); response.end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    browser = await chromium.launch({executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true});
    const page = await browser.newPage({userAgent: 'Chrome YunTavern/0.11.0'});
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(metadata => {
        window.context = {characterId: 0, characters: [{avatar: 'ark.png', data: {extensions: {tavern_helper: {scripts: [{name: 'ARK_UI'}]}}}}], chatId: 'test', chatMetadata: metadata,
            getRequestHeaders: () => ({'Content-Type': 'application/json'})};
        window.SillyTavern = {getContext: () => window.context};
    }, metadata);
    await page.evaluate(() => import('/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/tablet-adapter.mjs'));
    await page.waitForFunction(() => document.querySelector('#ark-tablet-sync').textContent.includes('已连接'));
    const save = () => page.evaluate(async () => {
        return window.__ARK_TABLET_SYNC__.saveChat({avatar_url: 'ark.png', file_name: 'test',
            chat: [{chat_metadata: window.context.chatMetadata}, {mes: '开篇', extra: {unknown: true}}, {mes: '77楼完成'}]});
    });
    await page.evaluate(async ({binding, book}) => {
        book.entries[4].content = '已清理黑蛇';
        if (!await window.__ARK_TABLET_SYNC__.stageBook(binding, book)) throw Error('not staged');
        if (window.__ARK_TABLET_SYNC__.readStaged(binding).entries[4].content !== '已清理黑蛇') throw Error('staged read failed');
    }, {binding, book: JSON.parse(fs.readFileSync(bookFile))});
    if (!await save()) throw Error('save rejected');
    let snapshot = store.snapshot({avatar: 'ark.png', chat: 'test'});
    if (snapshot.rows.length !== 3 || snapshot.worldbook.entries[4].content !== '已清理黑蛇' || snapshot.rows[0].create_date !== 'preserved') throw Error('paired save mismatch');
    console.log('PASS authenticated router and real worker paired save preserve header and worldbook');
    await page.addScriptTag({content: fs.readFileSync('C:/Users/86157/Desktop/明日方舟_使用包/继续施工仓库/extensions/arknights-copy-worldbook/core/native_host.js', 'utf8')});
    await page.evaluate(async ({binding}) => {
        window.context.saveChat = () => window.__ARK_TABLET_SYNC__.saveChat({avatar_url: 'ark.png', file_name: 'test',
            chat: [{chat_metadata: window.context.chatMetadata}, {mes: '开篇', extra: {unknown: true}}, {mes: '77楼完成'}]});
        const host = window.__ARK_CWB_NATIVE_HOST__.createNativeHost(window);
        // The mock exposes the real worldbook get route through its current snapshot.
        window.__testHost = host;
        await host.prepare('test');
        const entries = host.readBook(binding);
        entries.find(entry => entry.uid === 4).content = '宿主实际写入的新资料';
        host.writeBook(binding, entries);
        await host.flush();
    }, {binding});
    if (JSON.parse(fs.readFileSync(bookFile)).entries[4].content !== '宿主实际写入的新资料') throw Error('native flush did not commit');
    console.log('PASS actual independent-memory host.flush stages, reads back and commits the pair');
    const history = await page.evaluate(async () => {
        const {readTabletHistory} = await import('/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/history-client.mjs');
        const result = await readTabletHistory({avatar_url: 'ark.png', file_name: 'test'}, window.context.getRequestHeaders());
        return {data: result.data, revision: result.response.headers.get('X-Chat-Revision')};
    });
    if (history.data.length !== 3 || history.revision !== store.snapshot({avatar: 'ark.png', chat: 'test'}).chat_revision) throw Error('paged client mismatch');
    console.log('PASS browser paged history and worker parsing preserve the native chat revision');
    const mismatched = await page.evaluate(async rows => {
        try {await window.__ARK_TABLET_SYNC__.restoreRows('ark.png', 'test', rows, '0'.repeat(64)); return false;}
        catch (error) {return error.status === 409;}
    }, history.data);
    if (!mismatched) throw Error('a newer snapshot silently replaced the loaded history baseline');
    console.log('PASS history/snapshot revision mismatch blocks a stale local save baseline');
    const fresh = await page.evaluate(async binding => {
        window.context.chatId = 'brand-new';
        try {
            return await window.__ARK_TABLET_SYNC__.saveChat({avatar_url: 'ark.png', file_name: 'brand-new',
                chat: [{chat_metadata: {world_info: binding}}, {mes: '新聊天开场'}]});
        } finally {window.context.chatId = 'test';}
    }, binding);
    if (fresh !== false) throw Error('new chat did not use native first-save creator');
    console.log('PASS new chats use the native initial-file creator before paired synchronization');
    fs.writeFileSync(path.join(path.dirname(chatFile), 'baseline.jsonl'), [{chat_metadata: {world_info: null}}, {mes: '尚未开启专属世界书'}].map(row => JSON.stringify(row)).join('\n'));
    const firstBinding = await page.evaluate(async binding => {
        window.context.chatId = 'baseline';
        try {
            return await window.__ARK_TABLET_SYNC__.saveChat({avatar_url: 'ark.png', file_name: 'baseline',
                chat: [{chat_metadata: {world_info: binding}}, {mes: '第一次进入剧情'}]});
        } finally {window.context.chatId = 'test';}
    }, binding);
    if (firstBinding !== false) throw Error('first clone binding did not use native creator');
    console.log('PASS baseline chats establish their first dedicated binding through the native saver');
    offline = true;
    const failed = await save().then(() => false, () => true);
    if (!failed) throw Error('offline save unexpectedly acknowledged');
    if (!await page.locator('#ark-tablet-sync').textContent().then(text => text.includes('本机已保存'))) throw Error('offline status missing');
    const cloud = store.snapshot({avatar: 'ark.png', chat: 'test'});
    const restored = await page.evaluate(rows => window.__ARK_TABLET_SYNC__.restoreRows('ark.png', 'test', rows), cloud.rows);
    if (restored.at(-1).mes !== '77楼完成') throw Error('local restore failed');
    offline = false;
    await page.evaluate(() => window.__ARK_TABLET_SYNC__.retry());
    console.log('PASS failed cloud save retains local data and retry confirms receipt');
    fs.appendFileSync(bookFile, '\n');
    if (!await save().then(() => false, () => true)) throw Error('conflict not rejected');
    if (!await page.locator('#ark-tablet-sync').textContent().then(text => text.includes('冲突'))) throw Error('conflict status missing');
    const originalBytes = fs.readFileSync(chatFile);
    await page.evaluate(() => window.__ARK_TABLET_SYNC__.fork());
    if (!originalBytes.equals(fs.readFileSync(chatFile))) throw Error('fork overwrote original');
    if (fs.readdirSync(path.dirname(chatFile)).filter(name => name.startsWith('平板另存-')).length !== 1 || fs.readdirSync(dirs.worlds).length !== 2) throw Error('fork missing pair');
    console.log('PASS external conflict rejected and local version forked to independent pair');
} finally {
    await browser?.close(); await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, {recursive: true, force: true});
}
