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
    try { body = JSON.parse(init.body); } catch { return originalFetch(input, init); }
    if (typeof body.name !== 'string') return originalFetch(input, init);
    const name = body.name;
    const action = url.pathname.split('/').at(-1);
    if (action === 'get') {
        const response = await originalFetch(input, init);
        if (response.ok && response.headers.has('X-World-Revision')) revisions.set(name, response.headers.get('X-World-Revision'));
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
    remember(name, revision) { revisions.set(name, revision); },
    get(name) { return revisions.get(name); }
};
