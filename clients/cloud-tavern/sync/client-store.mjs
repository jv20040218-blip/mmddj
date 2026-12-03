import {commitId} from './changes.mjs';
// Per-user local journal. Memory entries are opaque data owned by the card.
const stores = ['sessions', 'messages', 'entries', 'outbox', 'receipts'];
const copy = value => structuredClone(value);
const keyOf = session => JSON.stringify([session.origin, session.user, session.avatar, session.chat]);
const uploads = new Map();

export function openLocalStore(name = 'ark-app-sync-v1') {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
            for (const name of stores) request.result.createObjectStore(name);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('local_database_blocked'));
        request.onsuccess = () => resolve(new LocalStore(request.result));
    });
}

export class LocalStore {
    constructor(db) { this.db = db; }
    close() { this.db.close(); }

    pendingSessions(identity) {
        return this.transaction('readonly', (store, done) => {
            const request = store('sessions').getAll();
            request.onsuccess = () => done(request.result.filter(state => state.pending.length &&
                state.session.origin === identity[0] && state.session.user === identity[1])
                .map(state => ({session: state.session, status: state.status, count: state.pending.length})));
        });
    }

    transaction(mode, callback) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(stores, mode, mode === 'readwrite' ? {durability: 'strict'} : undefined);
            const access = name => tx.objectStore(name);
            let result;
            tx.oncomplete = () => resolve(copy(result));
            tx.onabort = () => reject(tx.error || new Error('local_transaction_aborted'));
            tx.onerror = () => {};
            try { callback(access, value => { result = value; }); }
            catch (error) { tx.abort(); reject(error); }
        });
    }

    // Never replace pending local edits with a refreshed cloud snapshot.
    seed(session, snapshot) {
        const key = keyOf(session);
        return this.transaction('readwrite', (store, done) => {
            const request = store('sessions').get(key);
            request.onsuccess = () => {
                if (request.result?.pending.length) { done(request.result); return; }
                // Cloud confirmed data may have changed on another device.
                if (request.result) {
                    store('messages').delete(IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
                    store('entries').delete(IDBKeyRange.bound([key, ''], [key, '\uffff']));
                }
                const state = {session, binding: snapshot.binding, chat_revision: snapshot.chat_revision,
                    book_revision: snapshot.book_revision, local_revision: 0, synced_revision: 0,
                    pending: [], status: 'synced', count: snapshot.rows.length,
                    book: {...snapshot.worldbook, entries: {}}, last_confirmed: Date.now()};
                snapshot.rows.forEach((row, index) => store('messages').put(row, [key, index]));
                for (const [uid, entry] of Object.entries(snapshot.worldbook.entries)) {
                    store('entries').put(entry, [key, uid]);
                }
                store('sessions').put(state, key);
                done(state);
            };
        });
    }

    read(session) {
        const key = keyOf(session);
        return this.transaction('readonly', (store, done) => {
            const state = store('sessions').get(key);
            state.onsuccess = () => {
                if (!state.result) { done(null); return; }
                const rows = store('messages').getAll(IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]));
                const entries = store('entries').getAll(IDBKeyRange.bound([key, ''], [key, '\uffff']));
                entries.onsuccess = () => done({...state.result, rows: rows.result,
                    worldbook: {...state.result.book, entries: Object.fromEntries(entries.result.map(entry => [entry.uid, entry]))}});
            };
        });
    }

    readPage(session, start, limit = 40) {
        if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
            return Promise.reject(new Error('invalid_page'));
        }
        const key = keyOf(session);
        return this.transaction('readonly', (store, done) => {
            const request = store('messages').getAll(IDBKeyRange.bound([key, start], [key, start + limit - 1]));
            request.onsuccess = () => done(request.result);
        });
    }

    // The caller supplies already-validated operations and a resulting local pair.
    // Only changed message rows/entries are written, avoiding whole-chat snapshots in outbox.
    save(session, expectedLocalRevision, next, operations) {
        const key = keyOf(session);
        return this.transaction('readwrite', (store, done) => {
            const request = store('sessions').get(key);
            request.onsuccess = () => {
                const state = request.result;
                if (!state || state.local_revision !== expectedLocalRevision || state.binding !== next.binding) {
                    txAbort(store); return;
                }
                const revision = state.local_revision + 1;
                const id = commitId();
                for (const change of operations.message_changes) {
                    if (change.remove) store('messages').delete([key, change.index]);
                    else store('messages').put(change.value, [key, change.index]);
                }
                for (const change of operations.entry_changes) {
                    if (change.remove) store('entries').delete([key, String(change.uid)]);
                    else store('entries').put(change.value, [key, String(change.uid)]);
                }
                store('outbox').add({id, key, session, revision, request: null,
                    chat_operations: operations.chat_operations, book_operations: operations.book_operations,
                    attempts: 0}, id);
                const updated = {...state, book: {...next.worldbook, entries: {}}, count: next.rows.length,
                    local_revision: revision, pending: [...state.pending, id], status: 'pending'};
                store('sessions').put(updated, key);
                done({commit_id: id, local_revision: revision, durability: 'local', sync_state: 'pending'});
            };
        });
    }

    freezeNext(session) {
        const key = keyOf(session);
        return this.transaction('readwrite', (store, done) => {
            const request = store('sessions').get(key);
            request.onsuccess = () => {
                const state = request.result;
                if (!state?.pending.length || state.status === 'conflict') { done(null); return; }
                const item = store('outbox').get(state.pending[0]);
                item.onsuccess = () => {
                    const job = item.result;
                    job.request ||= {commit_id: job.id, session: {avatar: session.avatar, chat: session.chat},
                        binding: state.binding, expected_chat_revision: state.chat_revision,
                        expected_book_revision: state.book_revision,
                        chat_operations: job.chat_operations, book_operations: job.book_operations};
                    job.attempts++;
                    store('outbox').put(job, job.id);
                    store('sessions').put({...state, status: 'syncing'}, key);
                    done(job);
                };
            };
        });
    }

    acknowledge(session, id, receipt) {
        const key = keyOf(session);
        return this.transaction('readwrite', (store, done) => {
            const request = store('sessions').get(key);
            request.onsuccess = () => {
                const state = request.result;
                if (state && !state.pending.includes(id)) {
                    const previous = store('receipts').get(id);
                    previous.onsuccess = () => {
                        if (JSON.stringify(previous.result) !== JSON.stringify(receipt)) txAbort(store);
                        else done(state);
                    };
                    return;
                }
                if (state?.pending[0] !== id || !receipt.committed || receipt.commit_id !== id || receipt.binding !== state.binding) {
                    txAbort(store); return;
                }
                const item = store('outbox').get(id);
                item.onsuccess = () => {
                    const pending = state.pending.slice(1);
                    const updated = {...state, pending, synced_revision: item.result.revision,
                        chat_revision: receipt.chat_revision, book_revision: receipt.book_revision,
                        last_confirmed: Date.now(), status: pending.length ? 'pending' : 'synced'};
                    store('receipts').put(receipt, id);
                    store('outbox').delete(id);
                    store('sessions').put(updated, key);
                    done(updated);
                };
            };
        });
    }

    mark(session, status) {
        const key = keyOf(session);
        return this.transaction('readwrite', (store, done) => {
            const request = store('sessions').get(key);
            request.onsuccess = () => {
                if (request.result) store('sessions').put({...request.result, status}, key);
                done(status);
            };
        });
    }
}

function txAbort(store) { store('sessions').transaction.abort(); }

// The immutable request survives an ambiguous network failure. Query its receipt
// before retrying, and never let one signed-in identity upload another user's queue.
export async function syncSession(store, session, transport, currentIdentity) {
    const expectedIdentity = JSON.stringify([session.origin, session.user]);
    const key = keyOf(session);
    const previous = uploads.get(key) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
        while (JSON.stringify(currentIdentity()) === expectedIdentity) {
            const job = await store.freezeNext(session);
            if (!job) return;
            try {
                let receipt = job.attempts > 1 ? await transport.status(job.id) : null;
                if (!receipt) receipt = await transport.commit(job.request);
                await store.acknowledge(session, job.id, receipt);
            } catch (error) {
                await store.mark(session, error.status === 409 ? 'conflict' : error.status === 401 ? 'authentication' : 'offline');
                throw error;
            }
        }
    });
    uploads.set(key, task);
    try { return await task; }
    finally { if (uploads.get(key) === task) uploads.delete(key); }
}
