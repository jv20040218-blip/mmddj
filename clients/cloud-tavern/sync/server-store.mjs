// Storage and transaction logic for the tablet sync protocol.
// The host must route native chat/worldbook writers through its revision checks before enabling writes.
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value));
const rowsToBytes = rows => Buffer.from(rows.map(row => JSON.stringify(row)).join('\n'));
const validId = /^[a-f0-9-]{36}$/i;
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const cloneBookName = /^ARK-ChatLore-[a-z0-9]+-[a-z0-9]+$/i;

class SyncError extends Error {
    constructor(status, code) {
        super(code);
        this.status = status;
        this.code = code;
    }
}

function requireValue(condition, code, status = 400) {
    if (!condition) throw new SyncError(status, code);
}

function component(value) {
    requireValue(typeof value === 'string' && value.length > 0 && value.length <= 240 &&
        !/[\\/:*?"<>|\x00-\x1f]/u.test(value) && !['.', '..'].includes(value), 'invalid_name');
    return value;
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeRead(file, allowedDirectory) {
    const real = fs.realpathSync(file);
    requireValue(real.startsWith(allowedDirectory + path.sep) && real === file, 'invalid_resource_path');
    return fs.readFileSync(real);
}

function durableWrite(file, bytes) {
    const temp = file + '.' + randomUUID() + '.tmp';
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
        try {
            fs.writeFileSync(fd, bytes);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        fs.renameSync(temp, file);
        if (process.platform !== 'win32') {
            const directory = fs.openSync(path.dirname(file), 'r');
            try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
        }
    } finally {
        fs.rmSync(temp, {force: true});
    }
}

export function applyOperations(rows, book, chatOps, bookOps) {
    requireValue(Array.isArray(chatOps) && Array.isArray(bookOps), 'invalid_operations');
    requireValue(chatOps.length + bookOps.length <= 10000, 'too_many_operations');
    const nextRows = structuredClone(rows);
    const nextBook = structuredClone(book);
    for (const op of chatOps) {
        requireValue(isRecord(op), 'invalid_chat_operation');
        if (op.kind === 'append') {
            requireValue(isRecord(op.value) && typeof op.value.mes === 'string', 'invalid_message');
            nextRows.push(op.value);
            continue;
        }
        if (op.kind === 'metadata') {
            requireValue(isRecord(op.value) && hash(encode(nextRows[0].chat_metadata)) === op.expected, 'metadata_changed', 409);
            const old = nextRows[0].chat_metadata;
            requireValue(old.world_info === op.value.world_info && old.integrity === op.value.integrity, 'binding_or_integrity_changed');
            nextRows[0].chat_metadata = op.value;
            continue;
        }
        requireValue(['replace', 'remove'].includes(op.kind) && Number.isInteger(op.index) &&
            op.index > 0 && op.index < nextRows.length, 'invalid_message_index');
        requireValue(hash(encode(nextRows[op.index])) === op.expected, 'message_changed', 409);
        if (op.kind === 'replace') {
            requireValue(isRecord(op.value) && typeof op.value.mes === 'string', 'invalid_message');
            nextRows[op.index] = op.value;
        } else nextRows.splice(op.index, 1);
    }
    requireValue(nextRows.length > 1 || rows.length === 1, 'refusing_empty_chat_overwrite');
    for (const op of bookOps) {
        requireValue(isRecord(op) && ['upsert', 'remove'].includes(op.kind) &&
            Number.isSafeInteger(op.uid) && op.uid >= 0, 'invalid_worldbook_operation');
        const before = own(nextBook.entries, op.uid) ? hash(encode(nextBook.entries[op.uid])) : null;
        requireValue(before === op.expected, 'worldbook_entry_changed', 409);
        if (op.kind === 'upsert') {
            requireValue(isRecord(op.value) && op.value.uid === op.uid, 'invalid_worldbook_entry');
            nextBook.entries[op.uid] = op.value;
        } else delete nextBook.entries[op.uid];
    }
    return {rows: nextRows, book: nextBook};
}

export function createSyncStore(directories, options = {}) {
    const {root, chats, worlds} = directories;
    const ledger = path.join(root, 'ark-app-sync-v1');
    const intent = path.join(ledger, 'pending.json');
    const permitWrites = options.permitWrites === true;

    function resolveSession(session) {
        requireValue(isRecord(session) && typeof session.avatar === 'string' && session.avatar.endsWith('.png'), 'invalid_session');
        const avatar = component(session.avatar);
        const chat = component(session.chat);
        const chatFile = path.resolve(chats, avatar.slice(0, -4), chat + '.jsonl');
        requireValue(chatFile.startsWith(path.resolve(chats) + path.sep), 'invalid_resource_path');
        return {avatar, chat, chatFile};
    }

    function readSession(session) {
        const paths = resolveSession(session);
        let chatBytes;
        try { chatBytes = safeRead(paths.chatFile, path.resolve(chats)); }
        catch (error) { if (error.code === 'ENOENT') throw new SyncError(404, 'chat_not_found'); throw error; }
        const rows = chatBytes.toString('utf8').replace(/^\uFEFF/u, '').split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
        requireValue(isRecord(rows[0]?.chat_metadata), 'invalid_chat');
        const binding = rows[0].chat_metadata.world_info;
        requireValue(typeof binding === 'string' && cloneBookName.test(binding), 'dedicated_worldbook_required');
        const bookFile = path.resolve(worlds, binding + '.json');
        let bookBytes;
        try { bookBytes = safeRead(bookFile, path.resolve(worlds)); }
        catch (error) { if (error.code === 'ENOENT') throw new SyncError(409, 'worldbook_not_found'); throw error; }
        const book = JSON.parse(bookBytes);
        requireValue(isRecord(book.entries) && book.ark_chat_scope === JSON.stringify([paths.avatar, paths.chat]), 'worldbook_scope_mismatch', 409);
        return {...paths, bookFile, binding, rows, book, chatRevision: hash(chatBytes), bookRevision: hash(bookBytes)};
    }

    function receiptFile(id) {
        requireValue(validId.test(id), 'invalid_commit_id');
        return path.join(ledger, id + '.json');
    }

    // Redo after interruption. Readers are held until recovery completes.
    function recover() {
        if (!fs.existsSync(intent)) return;
        requireValue(permitWrites, 'pending_transaction_requires_recovery', 503);
        const transaction = JSON.parse(fs.readFileSync(intent, 'utf8'));
        for (const entry of transaction.files) {
            const file = path.resolve(root, entry.relative);
            requireValue(file.startsWith(path.resolve(chats) + path.sep) ||
                file.startsWith(path.resolve(worlds) + path.sep), 'invalid_journal_target');
            const next = Buffer.from(entry.data, 'base64');
            let current = null;
            if (fs.existsSync(file)) current = hash(fs.readFileSync(file));
            if (current === hash(next)) continue;
            requireValue(current === entry.expected, 'pending_transaction_conflict', 409);
            durableWrite(file, next);
            options.afterWrite?.(file);
        }
        durableWrite(receiptFile(transaction.id), encode(transaction.receipt));
        fs.unlinkSync(intent);
    }

    function startCommit(id, payloadHash, chatFile, chatBytes, bookFile, bookBytes, previous, response) {
        const entry = (file, bytes, expected) => ({relative: path.relative(root, file), data: bytes.toString('base64'), expected});
        const receipt = {payloadHash, response};
        const files = [entry(bookFile, bookBytes, previous.bookRevision), entry(chatFile, chatBytes, previous.chatRevision)];
        durableWrite(intent, encode({id, files, receipt}));
        recover();
        return response;
    }

    function withCommit(input, apply) {
        requireValue(permitWrites, 'native_writer_integration_required', 503);
        requireValue(isRecord(input) && typeof input.commit_id === 'string', 'invalid_commit');
        const receipt = receiptFile(input.commit_id);
        fs.mkdirSync(ledger, {recursive: true, mode: 0o700});
        recover();
        const payloadHash = hash(encode(input));
        if (fs.existsSync(receipt)) {
            const previous = JSON.parse(fs.readFileSync(receipt, 'utf8'));
            requireValue(previous.payloadHash === payloadHash, 'commit_id_already_used', 409);
            return previous.response;
        }
        return apply(payloadHash);
    }

    function snapshotSummary(chatRevision, bookRevision, binding) {
        return {chat_revision: chatRevision, book_revision: bookRevision, binding,
            snapshot_id: hash(encode([chatRevision, bookRevision, binding]))};
    }

    return {
        recover,
        capabilities: () => ({protocol: 1, mode: permitWrites ? 'paired-writes' : 'read-only', supports_groups: false}),
        snapshot(session) {
            recover();
            const current = readSession(session);
            return {...snapshotSummary(current.chatRevision, current.bookRevision, current.binding), rows: current.rows, worldbook: current.book};
        },
        commit(input) {
            return withCommit(input, payloadHash => {
                const current = readSession(input.session);
                requireValue(input.binding === current.binding && input.expected_chat_revision === current.chatRevision &&
                    input.expected_book_revision === current.bookRevision, 'cloud_revision_changed', 409);
                const next = applyOperations(current.rows, current.book, input.chat_operations, input.book_operations);
                const chat = rowsToBytes(next.rows);
                const book = encode(next.book);
                const summary = snapshotSummary(hash(chat), hash(book), current.binding);
                return startCommit(input.commit_id, payloadHash, current.chatFile, chat, current.bookFile, book, current,
                    {committed: true, commit_id: input.commit_id, ...summary});
            });
        },
        status(id) {
            recover();
            const file = receiptFile(id);
            return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).response : null;
        },
        fork(input) {
            return withCommit(input, payloadHash => {
                const current = readSession(input.session);
                const local = input.local_snapshot;
                requireValue(isRecord(local) && Array.isArray(local.rows) && local.rows.length > 1 &&
                    isRecord(local.rows[0]?.chat_metadata) && isRecord(local.worldbook?.entries), 'invalid_local_snapshot');
                const originalScope = JSON.stringify([current.avatar, current.chat]);
                requireValue(local.worldbook.ark_chat_scope === originalScope &&
                    local.rows[0].chat_metadata.world_info === input.binding && cloneBookName.test(input.binding), 'local_snapshot_scope_mismatch');
                requireValue(local.rows.slice(1).every(row => isRecord(row) && typeof row.mes === 'string'), 'invalid_message');
                const next = {rows: structuredClone(local.rows), book: structuredClone(local.worldbook)};
                const suffix = hash(encode(input.commit_id)).slice(0, 12);
                const name = '平板另存-' + suffix;
                const binding = 'ARK-ChatLore-app-' + suffix;
                const chatFile = path.join(path.dirname(current.chatFile), name + '.jsonl');
                const bookFile = path.join(path.dirname(current.bookFile), binding + '.json');
                requireValue(!fs.existsSync(chatFile) && !fs.existsSync(bookFile), 'fork_exists', 409);
                const metadata = next.rows[0].chat_metadata;
                metadata.world_info = binding;
                const pointer = metadata.variables?.ark_story_v2;
                if (isRecord(pointer)) {
                    pointer.book = binding;
                    if (own(pointer, 'clone_book')) pointer.clone_book = binding;
                    if (isRecord(pointer.state)) pointer.state.clone_book = binding;
                }
                next.book.ark_chat_scope = JSON.stringify([current.avatar, name]);
                const chat = rowsToBytes(next.rows);
                const book = encode(next.book);
                return startCommit(input.commit_id, payloadHash, chatFile, chat, bookFile, book,
                    {chatRevision: null, bookRevision: null}, {committed: true, commit_id: input.commit_id,
                        session: {avatar: current.avatar, chat: name}, ...snapshotSummary(hash(chat), hash(book), binding)});
            });
        }
    };
}
