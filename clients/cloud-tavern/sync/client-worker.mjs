import {openLocalStore, syncSession} from './client-store.mjs';
import {prepareChanges} from './changes.mjs';

const storePromise = openLocalStore();
let identity = null;
const inflight = new Map();

// All JSON comparison, hashing and IndexedDB work occurs outside the UI thread.
// Native integration must explicitly opt into this protocol before saving locally.
self.onmessage = async event => {
    const {id, operation, session, payload} = event.data;
    try {
        const store = await storePromise;
        let result;
        switch (operation) {
        case 'identity':
            identity = payload;
            result = true;
            break;
        case 'seed':
            result = await store.seed(session, payload);
            break;
        case 'read':
            result = await store.read(session);
            break;
        case 'pending':
            result = identity ? await store.pendingSessions(identity) : [];
            break;
        case 'page':
            result = await store.readPage(session, payload.start, payload.limit);
            break;
        case 'save': {
            const before = await store.read(session);
            if (!before) throw new Error('local_snapshot_required');
            result = await store.save(session, payload.expected_revision, payload.next,
                prepareChanges(before, payload.next));
            break;
        }
        case 'sync': {
            // Transfer network requests to the authenticated page. Secrets never
            // enter this worker's persisted journal.
            const transport = {
                status: commitId => network({kind: 'status', commitId}),
                commit: request => network({kind: 'commit', request})
            };
            result = await syncSession(store, session, transport, () => identity);
            break;
        }
        case 'network-result': {
            const pending = inflight.get(payload.id);
            inflight.delete(payload.id);
            if (!pending) return;
            if (payload.error) pending.reject(Object.assign(new Error(payload.error.message), payload.error));
            else pending.resolve(payload.result);
            return;
        }
        default:
            throw new Error('unsupported_operation');
        }
        self.postMessage({id, result});
    } catch (error) {
        self.postMessage({id, error: {message: error.message, status: error.status}});
    }
};

let networkId = 0;
function network(request) {
    const id = ++networkId;
    return new Promise((resolve, reject) => {
        inflight.set(id, {resolve, reject});
        self.postMessage({network: {id, ...request}});
    });
}
