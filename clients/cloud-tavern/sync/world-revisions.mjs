import {sha256} from './ark-snapshot-hash.mjs';
// Installed in every page so desktop editors and tablet writes share the same CAS.
const revisions = new Map();
const originalFetch = globalThis.fetch.bind(globalThis);
const writes = new Map();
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
                    const reply = await originalFetch('/api/worldinfo/get', {method:'POST',headers:init.headers,body:JSON.stringify({name:'ARK-BookSnapshot-'+pin.snapshot_sha256})});
                    if (!reply.ok) throw Error('Snapshot unavailable');
                    const source = (await reply.json())?.entries?.[2147482999];
                    if (source?.comment !== row.comment || source.disable !== true || sha256(source.content) !== pin.snapshot_sha256) throw Error('Snapshot integrity failure');
                    row.content = JSON.stringify({...JSON.parse(source.content),switches:pin.switches || {}});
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
