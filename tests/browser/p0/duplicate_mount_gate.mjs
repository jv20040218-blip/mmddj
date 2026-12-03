import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const server = spawn(process.execPath, ['tests/browser/p0/server.cjs'], {cwd: repo, stdio: ['ignore', 'pipe', 'pipe']});
let browser;
try {
    const port = await new Promise((resolve, reject) => {
        let output = '';
        const timer = setTimeout(() => reject(Error('server startup failed')), 10000);
        server.stdout.on('data', chunk => {output += chunk; const match = output.match(/"port":(\d+)/); if (match) {clearTimeout(timer); resolve(Number(match[1]));}});
    });
    browser = await chromium.launch({executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true});
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + port);
    await page.waitForSelector('.ark-startup-mount-point .opening-card');
    async function duplicate(event, selector) {
        return page.evaluate(async ({event, selector}) => {
            const element = document.querySelector('.mes[mesid="0"] .mes_text');
            for (let i = 0; i < 3; i++) document.dispatchEvent(new CustomEvent(event, {detail: {containerEl: element}}));
            await new Promise(resolve => setTimeout(resolve, 50));
            return document.querySelectorAll(selector).length;
        }, {event, selector});
    }
    assert(await duplicate('ark:chat-mount-startup', '.ark-startup-mount-point .opening-card') > 0, 'duplicate startup event cleared the current page');
    await page.locator('.ark-startup-mount-point .opening-card').nth(1).click();
    await page.waitForSelector('.ark-return-btn-mount-point a');
    assert.equal(await duplicate('ark:chat-mount-return', '.ark-return-btn-mount-point a'), 1);
    assert.equal(await page.evaluate(async () => {
        document.dispatchEvent(new CustomEvent('ark:chat-mount-startup', {detail: {containerEl: document.createElement('div')}}));
        await new Promise(resolve => setTimeout(resolve, 50));
        return document.querySelectorAll('.ark-return-btn-mount-point a').length;
    }), 1);
    const empty = await page.evaluate(() => {
        const element = document.querySelector('.ark-return-btn-mount-point');
        element.replaceChildren();
        return element.isConnected;
    });
    assert(empty);
    await page.waitForSelector('.ark-return-btn-mount-point a', {timeout: 5000});
    console.log('4/4 assertions passed');
} finally {await browser?.close(); server.kill();}
