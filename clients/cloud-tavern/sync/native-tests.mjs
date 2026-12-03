import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';

const source = fs.readFileSync(new URL('./native-fixed/public/script.js', import.meta.url), 'utf8');
test('tablet rendering bounds mounted messages while retaining complete chat', async () => {
    const start = source.indexOf('export async function printMessages()');
    const end = source.indexOf('\n/**', start);
    const code = source.slice(start, end).replace('export ', '');
    for (const [agent, expected] of [['YunTavern/0.10.0', 960], ['Desktop', 0]]) {
        const chat = Array.from({length: 1000}, (_, i) => ({mes: String(i)}));
        let rendered;
        const context = {chat, navigator: {userAgent: agent}, power_user: {chat_truncation: 0}, chatElement: {append() {}},
            redisplayChat: async value => {rendered = value;}, scrollChatToBottom() {}, delay: async () => {},
            debounce_timeout: {short: 1}, scrollOnMediaLoad() {}};
        vm.createContext(context); vm.runInContext(code, context);
        await context.printMessages();
        assert.equal(rendered.startIndex, expected);
        assert.equal(chat.length, 1000);
        assert.equal(chat[0].mes, '0');
    }
});

test('generation blocks all entry types until cloud confirmation', async () => {
    const start = source.indexOf('export async function Generate(');
    const end = source.indexOf("    console.log('Generate entered');", start);
    const code = source.slice(start, end).replace('export ', '') + '\nreturn "started";}';
    for (const type of ['normal', 'continue', 'regenerate', 'quiet']) {
        let checks = 0;
        const context = {__ARK_TABLET_SYNC__: {ensureCloudDurable: async () => {checks++; throw Error('conflict');}}};
        vm.createContext(context); vm.runInContext(code, context);
        await assert.rejects(() => context.Generate(type), /conflict/);
        assert.equal(checks, 1);
        assert.equal(await context.Generate(type, {}, true), 'started');
    }
});

test('native save intercept captures actual complete header and all messages', async () => {
    const start = source.indexOf('export async function saveChat({');
    const end = source.indexOf('\n/**', start);
    const code = source.slice(start, end).replace('export ', '');
    let captured;
    const context = {chatLoadBlocked: false, selected_group: false, characters: [{name: '方舟', avatar: 'ark.png', chat: 'test'}],
        this_chid: 0, chat_metadata: {world_info: 'ARK-ChatLore-test-1'}, name2: '方舟', neutralCharacterName: '',
        chat: [{mes: '旧楼', extra: {intact: true}}, {mes: '新楼'}], characterChatKey: (a,b) => a+b,
        __ARK_TABLET_SYNC__: {saveChat: async body => {captured = body; return true;}},
        console, toastr: {error() {throw Error('save failed');}}};
    vm.createContext(context); vm.runInContext(code, context);
    assert.equal(await context.saveChat(), true);
    assert.equal(captured.chat.length, 3);
    assert.equal(captured.chat[1].extra.intact, true);
    assert.equal(captured.avatar_url, 'ark.png');
});

test('worldbook guard rejects stale managed edits and preserves other editor compatibility', () => {
    const file = fs.readFileSync(new URL('./native-fixed/src/endpoints/worldinfo.js', import.meta.url), 'utf8');
    const code = file.slice(file.indexOf('function worldRevision'), file.indexOf("import path from"));
    const context = {fs, createHash}; vm.createContext(context); vm.runInContext(code, context);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-world-guard-'));
    try {
        const target = path.join(folder, 'book.json'); fs.writeFileSync(target, '{"entries":{}}');
        const request = (name, revision) => ({body: {name}, get: () => revision});
        const response = {status(code) {this.code = code; return this;}, json(value) {this.body = value;}};
        const revision = context.worldRevision(target);
        assert.equal(context.guardWorld(request('ARK-ChatLore-test', revision), response, target), true);
        fs.appendFileSync(target, '\n');
        assert.equal(context.guardWorld(request('ARK-ChatLore-test', revision), response, target), false);
        assert.equal(response.code, 409);
        assert.equal(context.guardWorld(request('ARK-ChatLore-test', undefined), response, target), false);
        assert.equal(context.guardWorld(request('普通世界书', undefined), response, target), true);
        assert.equal(context.guardWorld(request('ARK-ChatLore-new', 'new'), response, path.join(folder, 'new.json')), true);
    } finally {fs.rmSync(folder, {recursive: true, force: true});}
});
