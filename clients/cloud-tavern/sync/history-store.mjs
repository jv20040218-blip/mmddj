import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

function fail(status, code) { throw Object.assign(new Error(code), {status, code}); }
const signature = stat => [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
const part = value => typeof value === 'string' && value.length > 0 && value.length < 240 &&
    !/[\\/:*?"<>|\x00-\x1f]/u.test(value) && !['.', '..'].includes(value);

export function createHistoryReader(directories) {
    const cache = new Map();
    const pending = new Map();
    function locate(session) {
        if (!part(session?.avatar) || !session.avatar.endsWith('.png') || !part(session.chat)) fail(400, 'invalid_session');
        const file = path.resolve(directories.chats, session.avatar.slice(0, -4), session.chat + '.jsonl');
        const real = fs.realpathSync(file);
        if (real !== file || !real.startsWith(path.resolve(directories.chats) + path.sep)) fail(400, 'invalid_chat_path');
        return file;
    }
    async function index(file) {
        const before = fs.statSync(file, {bigint: true});
        if (before.size > 500n * 1024n * 1024n) fail(413, 'chat_too_large');
        const version = signature(before);
        if (cache.get(file)?.signature === version) return cache.get(file);
        if (pending.has(file)) return pending.get(file);
        const task = (async () => {
            const digest = createHash('sha256');
            const lines = [];
            let offset = 0, start = 0, content = false;
            for await (const chunk of fs.createReadStream(file, {highWaterMark: 256 * 1024})) {
                digest.update(chunk);
                let at = 0;
                while (at < chunk.length) {
                    const newline = chunk.indexOf(10, at);
                    const end = newline < 0 ? chunk.length : newline;
                    if (!content) content = chunk.subarray(at, end).some(byte => byte !== 32 && byte !== 9 && byte !== 13);
                    if (newline < 0) break;
                    if (content) lines.push({offset: start, bytes: offset + end - start});
                    start = offset + end + 1; content = false; at = end + 1;
                }
                offset += chunk.length;
            }
            if (content) lines.push({offset: start, bytes: offset - start});
            if (signature(fs.statSync(file, {bigint: true})) !== version) fail(409, 'chat_changed_during_index');
            const pages = [];
            for (let i = 0; i < lines.length;) {
                const first = i;
                let bytes = 0;
                while (i < lines.length && i - first < 40 && (bytes === 0 || bytes + lines[i].bytes <= 1024 * 1024)) {
                    bytes += lines[i++].bytes;
                }
                pages.push({start: first, count: i - first, bytes});
            }
            const result = {signature: version, revision: digest.digest('hex'), lines, pages};
            cache.delete(file); cache.set(file, result);
            while (cache.size > 20) cache.delete(cache.keys().next().value);
            return result;
        })();
        pending.set(file, task);
        try { return await task; }
        finally { pending.delete(file); }
    }
    return {
        async describe(session) {
            const value = await index(locate(session));
            return {revision: value.revision, total: value.lines.length, pages: value.pages};
        },
        async page(session, revision, pageNumber) {
            const file = locate(session);
            const value = await index(file);
            if (value.revision !== revision) fail(409, 'chat_revision_changed');
            if (!Number.isSafeInteger(pageNumber) || !value.pages[pageNumber]) fail(400, 'invalid_history_page');
            const page = value.pages[pageNumber];
            const handle = await fs.promises.open(file, 'r');
            try {
                if (signature(await handle.stat({bigint: true})) !== value.signature) fail(409, 'chat_revision_changed');
                const rows = [];
                for (const line of value.lines.slice(page.start, page.start + page.count)) {
                    const buffer = Buffer.alloc(line.bytes);
                    let read = 0;
                    while (read < buffer.length) {
                        const result = await handle.read(buffer, read, buffer.length - read, line.offset + read);
                        if (!result.bytesRead) fail(409, 'chat_changed_during_read');
                        read += result.bytesRead;
                    }
                    const row = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/u, ''));
                    if (!row || typeof row !== 'object' || Array.isArray(row)) fail(422, 'invalid_chat_record');
                    rows.push(row);
                }
                if (signature(fs.statSync(file, {bigint: true})) !== value.signature) fail(409, 'chat_revision_changed');
                return {revision, start: page.start, rows};
            } finally { await handle.close(); }
        }
    };
}
