import {compactTokenCache} from './ark-token-cache.mjs';
self.onmessage = event => {
    const request = indexedDB.open(event.data.name);
    request.onerror = () => self.postMessage({error:true});
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => {
        const db = request.result;
        try {
            const tx = db.transaction(event.data.store, 'readonly');
            const read = tx.objectStore(event.data.store).get('tokenCache');
            read.onsuccess = () => self.postMessage({cache:compactTokenCache(read.result)});
            tx.oncomplete = () => db.close();
            tx.onabort = () => {db.close();self.postMessage({error:true});};
        } catch (_) {db.close();self.postMessage({error:true});}
    };
};
