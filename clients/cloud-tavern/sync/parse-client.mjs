let worker;
let nextId = 0;
const pending = new Map();
export async function parseResponse(response) {
    if (!/YunTavern\//.test(navigator.userAgent)) return response.json();
    if (!worker) {
        worker = new Worker('/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/parse-worker.mjs?v=0.10.0', {type: 'module'});
        worker.onmessage = event => {
            const call = pending.get(event.data.id);
            pending.delete(event.data.id);
            if (!call) return;
            if (event.data.error) call.reject(new Error(event.data.error));
            else call.resolve(event.data.value);
        };
        worker.onerror = () => {
            for (const call of pending.values()) call.reject(new Error('历史记录解析失败，原存档已保留'));
            pending.clear(); worker.terminate(); worker = null;
        };
    }
    const buffer = await response.arrayBuffer();
    const id = ++nextId;
    return new Promise((resolve, reject) => {
        pending.set(id, {resolve, reject});
        worker.postMessage({id, buffer}, [buffer]);
    });
}
