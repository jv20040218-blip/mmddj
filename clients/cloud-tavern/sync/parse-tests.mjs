import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const root = path.dirname(fileURLToPath(import.meta.url));
const pack = fs.readFileSync('C:/Users/86157/Desktop/明日方舟_使用包/继续施工仓库/data/story_runtime.8dfc114e3d53b341.json.gz');
const server = http.createServer((req, res) => {
    if (req.url === '/pack') {res.end(pack); return;}
    if (req.url === '/scripts/ark-tablet-parse.mjs' || req.url.includes('parse-worker.mjs')) {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(fs.readFileSync(path.join(root, req.url.includes('worker') ? 'parse-worker.mjs' : 'parse-client.mjs'))); return;
    }
    res.setHeader('Content-Type', 'text/html'); res.end('<title>真实剧情包后台解析</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true});
try {
    const page = await browser.newPage({userAgent: 'YunTavern/0.10.0'});
    await page.goto('http://127.0.0.1:' + server.address().port);
    const result = await page.evaluate(async () => {
        const {parseResponse} = await import('/scripts/ark-tablet-parse.mjs');
        const bytes = await (await fetch('/pack')).arrayBuffer();
        let ticks = 0;
        const timer = setInterval(() => ticks++, 10);
        const start = performance.now();
        const data = await parseResponse(new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))));
        clearInterval(timer);
        const invalid = await parseResponse(new Response('{broken')).then(() => false, () => true);
        return {duration_ms: Math.round(performance.now() - start), ticks, invalid,
            version: data.data_version, nodes: data.corpus.nodes.length, texts: Object.keys(data.corpus.texts).length,
            serialized: JSON.stringify(data)};
    });
    const expected = JSON.parse((await import('node:zlib')).gunzipSync(pack));
    const digest = value => createHash('sha256').update(value).digest('hex');
    if (digest(result.serialized) !== digest(JSON.stringify(expected)) || !result.invalid || result.ticks < 2) throw Error('worker parse mismatch');
    delete result.serialized;
    console.log(JSON.stringify({passed: true, ...result}, null, 2));
} finally {await browser.close(); await new Promise(resolve => server.close(resolve));}
