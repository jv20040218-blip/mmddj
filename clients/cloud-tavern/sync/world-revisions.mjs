import {sha256} from './ark-snapshot-hash.mjs';
// Installed in every page so desktop editors and tablet writes share the same CAS.
const revisions = new Map();
const originalFetch = globalThis.fetch.bind(globalThis);
const writes = new Map();
const snapshotLoads = new Map();
const SNAPSHOT_PREFIX = 'ARK-BookSnapshot-';
const SNAPSHOT_CACHE_LIMIT = 4;

function loadSnapshot(name, headers) {
    const hit = snapshotLoads.get(name);
    if (hit) {
        snapshotLoads.delete(name);
        snapshotLoads.set(name, hit);
        return hit;
    }
    const pending = (async () => {
        const reply = await originalFetch('/api/worldinfo/get', {method:'POST', headers, body:JSON.stringify({name})});
        const text = await reply.text();
        const revision = reply.headers.get('X-World-Revision');
        const drop = () => { if (snapshotLoads.get(name) === pending) snapshotLoads.delete(name); };
        if (!reply.ok) {
            drop();
            return {ok:false, status:reply.status, headers:reply.headers, text, revision, verified:false};
        }
        let book;
        try { book = JSON.parse(text); }
        catch (error) { drop(); throw error; }
        const source = book?.entries?.[2147482999];
        const digest = name.slice(SNAPSHOT_PREFIX.length);
        let content;
        let verified = false;
        if (source?.comment === 'ARK::ChatLore::BookSnapshot::v1' && source.disable === true && /^[a-f0-9]{64}$/.test(digest) && sha256(source.content) === digest) {
            try { content = JSON.parse(source.content); verified = true; }
            catch (error) { drop(); throw error; }
        }
        if (!verified) drop();
        return {ok:true, status:reply.status, headers:reply.headers, text, book, content, revision, verified};
    })().catch(error => {
        if (snapshotLoads.get(name) === pending) snapshotLoads.delete(name);
        throw error;
    });
    while (snapshotLoads.size >= SNAPSHOT_CACHE_LIMIT) snapshotLoads.delete(snapshotLoads.keys().next().value);
    snapshotLoads.set(name, pending);
    return pending;
}
globalThis.fetch = async function (input, init) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (url.origin !== location.origin || !/^\/api\/worldinfo\/(get|edit|delete)$/.test(url.pathname) || typeof init?.body !== 'string') {
        return originalFetch(input, init);
    }
    let body;
    if (typeof init.arkWorldName === 'string') body = {name:init.arkWorldName};
    else try { body = JSON.parse(init.body); } catch { return originalFetch(input, init); }
    if (typeof body.name !== 'string') return originalFetch(input, init);
    const name = body.name;
    const action = url.pathname.split('/').at(-1);
    if (action === 'get' && name.startsWith(SNAPSHOT_PREFIX)) {
        const loaded = await loadSnapshot(name, init.headers);
        if (loaded.ok && loaded.revision) revisions.set(name, loaded.revision);
        const snapshotHeaders = new Headers(loaded.headers);
        snapshotHeaders.delete('content-length');
        snapshotHeaders.delete('content-encoding');
        return new Response(loaded.text || '', {status:loaded.status, headers:snapshotHeaders});
    }
    if (action === 'get') {
        const response = await originalFetch(input, init);
        if (response.ok && response.headers.has('X-World-Revision')) revisions.set(name, response.headers.get('X-World-Revision'));
        if (response.ok && !init.arkCompactSnapshot && /^ARK-ChatLore-/.test(name)) {
            const book = await response.clone().json();
            const row = book?.entries?.[2147482999];
            if (row?.comment === 'ARK::ChatLore::BookSnapshot::v1') {
                const pin = JSON.parse(row.content);
                if (pin.snapshot_sha256) {
                    if (!/^[a-f0-9]{64}$/.test(pin.snapshot_sha256)) throw Error('Invalid snapshot reference');
                    const loaded = await loadSnapshot(SNAPSHOT_PREFIX + pin.snapshot_sha256, init.headers);
                    if (!loaded.ok) throw Error('Snapshot unavailable');
                    const source = loaded.book?.entries?.[2147482999];
                    if (!loaded.verified || source?.comment !== row.comment) throw Error('Snapshot integrity failure');
                    row.content = JSON.stringify({...loaded.content, switches:pin.switches || {}});
                    const headers = new Headers(response.headers);
                    headers.delete('content-length'); headers.delete('content-encoding');
                    return new Response(JSON.stringify(book), {status:response.status,headers});
                }
            }
        }
        return response;
    }
    const previous = writes.get(name) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
        // Creating a book is allowed with the explicit new revision. Existing
        // managed books require an actual read; silently reading before a stale
        // write would defeat the version check.
        const headers = new Headers(init.headers);
        if (!headers.has('X-World-Revision')) headers.set('X-World-Revision', revisions.get(name) || 'new');
        const response = await originalFetch(input, {...init, headers});
        if (response.ok && name.startsWith(SNAPSHOT_PREFIX)) snapshotLoads.delete(name);
        if (response.ok && response.headers.has('X-World-Revision')) revisions.set(name, response.headers.get('X-World-Revision'));
        return response;
    });
    writes.set(name, task);
    try { return await task; }
    finally { if (writes.get(name) === task) writes.delete(name); }
};
globalThis.__ARK_WORLD_REVISIONS__ = {
    snapshotSupport: 1,
    remember(name, revision) { revisions.set(name, revision); },
    get(name) { return revisions.get(name); }
};
