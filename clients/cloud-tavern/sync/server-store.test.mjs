import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createSyncStore} from './server-store.mjs';

function fixture(t, options = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-sync-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const dirs = {root, chats:path.join(root,'chats'), worlds:path.join(root,'worlds')};
    fs.mkdirSync(path.join(dirs.chats,'ark'), {recursive:true});
    fs.mkdirSync(dirs.worlds);
    const session = {avatar:'ark.png', chat:'save'}, binding = 'ARK-ChatLore-fixture-1';
    const chatFile = path.join(dirs.chats,'ark','save.jsonl'), bookFile = path.join(dirs.worlds,binding+'.json');
    fs.writeFileSync(chatFile,[{chat_metadata:{world_info:binding,integrity:'baseline',variables:{ark_story_v2:{book:binding,state:{clone_book:binding}}}}},{is_user:true,mes:'开篇'}].map(row=>JSON.stringify(row)).join('\n'));
    fs.writeFileSync(bookFile,JSON.stringify({ark_chat_scope:JSON.stringify(['ark.png','save']),entries:{}}));
    const store = createSyncStore(dirs, {permitWrites:true,...options});
    const before = store.snapshot(session);
    const input = {commit_id:randomUUID(),session,binding,expected_chat_revision:before.chat_revision,expected_book_revision:before.book_revision,
        chat_operations:[{kind:'append',value:{is_user:false,mes:'第二楼',extra:{preserved:true}}}],book_operations:[{kind:'upsert',uid:4,expected:null,value:{uid:4,content:'新记忆'}}]};
    return {dirs,store,before,input,session,chatFile,bookFile};
}

test('commit and duplicate request keep both resources consistent', t => {
    const f = fixture(t);
    const receipt = f.store.commit(f.input);
    assert.deepEqual(f.store.status(f.input.commit_id),receipt);
    assert.deepEqual(f.store.commit(f.input),receipt);
    const after = f.store.snapshot(f.session);
    assert.equal(after.rows.length,3);
    assert.equal(after.rows[2].extra.preserved,true);
    assert.equal(after.worldbook.entries[4].content,'新记忆');
    assert.equal(after.snapshot_id,receipt.snapshot_id);
    assert.throws(()=>f.store.commit({...f.input,chat_operations:[]}),{code:'commit_id_already_used'});
});

test('a changed cloud book blocks both writes', t => {
    const f = fixture(t), chat = fs.readFileSync(f.chatFile);
    fs.appendFileSync(f.bookFile,'\n');
    assert.throws(()=>f.store.commit(f.input),{code:'cloud_revision_changed'});
    assert.deepEqual(fs.readFileSync(f.chatFile),chat);
    assert.equal(f.store.status(f.input.commit_id),null);
});

test('a crash after the book write replays the commit before reading', t => {
    const f = fixture(t,{afterWrite(){throw new Error('simulated interruption');}});
    assert.throws(()=>f.store.commit(f.input),/simulated interruption/);
    const recovered = createSyncStore(f.dirs,{permitWrites:true});
    assert.equal(recovered.snapshot(f.session).rows.length,3);
    assert(recovered.status(f.input.commit_id).committed);
    assert.equal(recovered.snapshot(f.session).worldbook.entries[4].content,'新记忆');
});

test('an offline fork survives a cloud conflict and preserves the original pair', t => {
    const f = fixture(t);
    fs.appendFileSync(f.chatFile,'\n'+JSON.stringify({mes:'电脑的新消息'}));
    const previous = fs.readFileSync(f.chatFile);
    const local = {rows:[...f.before.rows,{mes:'平板的分歧'}],worldbook:f.before.worldbook};
    const created = f.store.fork({...f.input,local_snapshot:local});
    const result = f.store.snapshot(created.session);
    assert.deepEqual(fs.readFileSync(f.chatFile),previous);
    assert.equal(result.rows.at(-1).mes,'平板的分歧');
    assert.equal(result.rows[0].chat_metadata.variables.ark_story_v2.state.clone_book,created.binding);
    assert.notEqual(created.binding,f.input.binding);
});

test('unintegrated hosts, different chat bindings, and arbitrary paths refuse writes', t => {
    const f = fixture(t);
    assert.throws(()=>createSyncStore(f.dirs).commit(f.input),{code:'native_writer_integration_required'});
    assert.throws(()=>f.store.snapshot({avatar:'../evil.png',chat:'save'}),{code:'invalid_name'});
    const book = JSON.parse(fs.readFileSync(f.bookFile));
    book.ark_chat_scope = JSON.stringify(['ark.png','another-save']);
    fs.writeFileSync(f.bookFile,JSON.stringify(book));
    assert.throws(()=>f.store.commit(f.input),{code:'worldbook_scope_mismatch'});
});
