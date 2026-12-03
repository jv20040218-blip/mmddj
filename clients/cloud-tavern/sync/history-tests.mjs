import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createHistoryReader} from './history-store.mjs';

function fixture(t, rows) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-history-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    fs.mkdirSync(path.join(root, 'ark'));
    const file = path.join(root, 'ark', 'test.jsonl');
    const bytes = Buffer.from('\uFEFF' + rows.map(row => JSON.stringify(row)).join('\r\n\r\n') + '\r\n');
    fs.writeFileSync(file, bytes);
    return {root, file, bytes, reader: createHistoryReader({chats: root}), session: {avatar: 'ark.png', chat: 'test'}};
}

test('large history pagination preserves every field, selected swipe and exact order', async t => {
    const rows = [{chat_metadata: {world_info: 'ARK-ChatLore-test-1', unknown: {untouched: true}}},
        ...Array.from({length: 244}, (_, i) => ({mes: ('楼' + i + '，记忆。').repeat(32000), swipe_id: 1,
            swipes: ['备选', '选中'], extra: {arbitrary: [i, '保留']}}))];
    const f = fixture(t, rows);
    const manifest = await f.reader.describe(f.session);
    assert.equal(manifest.revision, createHash('sha256').update(f.bytes).digest('hex'));
    assert.equal(manifest.total, rows.length);
    assert(manifest.pages.length > 10);
    const loaded = [];
    for (let i = 0; i < manifest.pages.length; i++) {
        const page = await f.reader.page(f.session, manifest.revision, i);
        loaded.splice(page.start, 0, ...page.rows);
    }
    assert.deepEqual(loaded, rows);
    console.log('Synthetic file bytes:', f.bytes.length, 'pages:', manifest.pages.length);
});

test('a changed history rejects all remaining pages of the old revision', async t => {
    const f = fixture(t, [{chat_metadata: {}}, {mes: '原文'}]);
    const manifest = await f.reader.describe(f.session);
    fs.appendFileSync(f.file, JSON.stringify({mes: '电脑的新一楼'}) + '\n');
    await assert.rejects(() => f.reader.page(f.session, manifest.revision, 0), {code: 'chat_revision_changed'});
    const current = await f.reader.describe(f.session);
    assert.notEqual(current.revision, manifest.revision);
});

test('invalid paths and page indices cannot return another file', async t => {
    const f = fixture(t, [{chat_metadata: {}}, {mes: '原文'}]);
    await assert.rejects(() => f.reader.describe({avatar: '../ark.png', chat: 'test'}), {code: 'invalid_session'});
    const meta = await f.reader.describe(f.session);
    await assert.rejects(() => f.reader.page(f.session, meta.revision, -1), {code: 'invalid_history_page'});
});
