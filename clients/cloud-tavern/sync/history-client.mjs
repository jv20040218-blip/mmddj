import {parseResponse} from '/scripts/ark-tablet-parse.mjs';

export async function readTabletHistory(body, headers, isCurrent = () => true) {
    const session = {avatar: body.avatar_url, chat: body.file_name};
    const controller = new AbortController();
    async function post(action, data) {
        const response = await fetch('/api/ark-app-sync/v1/history/' + action,
            {method: 'POST', headers, signal: controller.signal, cache: 'no-store', body: JSON.stringify(data)});
        if (!response.ok) throw Object.assign(new Error('历史记录读取失败，原存档已保留'), {status: response.status});
        return response;
    }
    let response;
    try { response = await post('index', {session}); }
    catch (error) {
        if (error.status !== 404) throw error;
        const original = await fetch('/api/chats/get', {method: 'POST', headers, cache: 'no-cache', body: JSON.stringify(body)});
        if (!original.ok) throw new Error('Chat could not be loaded');
        return {response: original, data: await parseResponse(original)};
    }
    const manifest = await response.json();
    if (!Array.isArray(manifest.pages) || !Number.isSafeInteger(manifest.total) || manifest.total < 0) throw new Error('invalid_history_manifest');
    const rows = new Array(manifest.total);
    let next = 0;
    async function reader() {
        while (next < manifest.pages.length) {
            if (!isCurrent()) throw new DOMException('chat_changed', 'AbortError');
            const pageNumber = next++;
            const pageResponse = await post('page', {session, revision: manifest.revision, page: pageNumber});
            const page = await parseResponse(pageResponse);
            const expected = manifest.pages[pageNumber];
            if (page.revision !== manifest.revision || page.start !== expected.start || page.rows.length !== expected.count) throw new Error('history_page_mismatch');
            page.rows.forEach((row, offset) => { rows[page.start + offset] = row; });
        }
    }
    try { await Promise.all([reader(), reader(), reader()]); }
    catch (error) { controller.abort(); throw error; }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) throw new Error('history_page_missing');
    return {response, data: rows};
}
