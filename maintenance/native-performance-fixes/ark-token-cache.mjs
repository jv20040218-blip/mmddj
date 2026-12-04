// Disposable counts only. Dialogue, lore and settings never enter this module.
export function compactTokenCache(cache, perChat = 2000, total = 20000) {
    const result = Object.create(null);
    let remaining = total;
    for (const name of Object.keys(cache || {}).slice(-100).reverse()) {
        const source = cache[name];
        if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
        const entries = Object.keys(source).slice(-Math.min(perChat, remaining))
            .filter(key => Number.isFinite(source[key])).map(key => [key, source[key]]);
        result[name] = Object.fromEntries(entries);
        remaining -= entries.length;
        if (remaining <= 0) break;
    }
    return Object.fromEntries(Object.entries(result).reverse());
}

export async function loadBoundedTokenCache(store, WorkerClass = globalThis.Worker) {
    if (!WorkerClass) return compactTokenCache(await store.getItem('tokenCache'));
    await store.ready();
    const config = store.config();
    if (store.driver && store.driver() !== 'asyncStorage') return compactTokenCache(await store.getItem('tokenCache'));
    return new Promise((resolve, reject) => {
        const worker = new WorkerClass(new URL('./ark-token-cache-worker.mjs', import.meta.url), {type:'module'});
        const timeout = setTimeout(() => {worker.terminate();reject(Error('token_cache_worker_timeout'));}, 15000);
        worker.onmessage = event => {
            clearTimeout(timeout);worker.terminate();
            if (event.data.error) reject(Error('token_cache_worker_read_failed'));
            else resolve(event.data.cache);
        };
        worker.onerror = () => {clearTimeout(timeout);worker.terminate();reject(Error('token_cache_worker_failed'));};
        worker.postMessage({name:config.name, store:config.storeName});
    });
}
