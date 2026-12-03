import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true});
try {
    const page = await browser.newPage();
    await page.setContent('<div id="chat"><div class="mes" mesid="0"><div class="mes_text">开篇</div></div></div><textarea id="send_textarea"></textarea>');
    await page.evaluate(() => {
        window.events = {};
        window.records = [];
        window.automatic = true;
        window.context = {chatId: 'A', characterId: 0, characters: [{avatar: 'ark.png', name: '方舟'}], chat: [{mes: '开篇'}],
            eventSource: {on(name, callback) { (window.events[name] ||= []).push(callback); }}};
        window.SillyTavern = {getContext: () => window.context};
        window.YtRestore = {load: () => '', save(token, payload) {
            const record = JSON.parse(payload); window.records.push(record);
            if (window.automatic) setTimeout(() => window.__ytSession.ack(record.requestId, true), 0);
        }};
    });
    await page.addScriptTag({content: fs.readFileSync(new URL('../app/src/main/assets/session.js', import.meta.url), 'utf8')});
    await page.waitForFunction(() => window.__ytSession.state().restoredFor);
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
        window.automatic = false;
        window.records.length = 0;
        document.querySelector('textarea').value = '长'.repeat(30000);
        window.__ytSession.saveNow();
    });
    assert.equal(await page.evaluate(() => window.records[0].draft.length), 30000);
    assert.equal(await page.evaluate(() => window.records[0].characterId), 'ark.png');
    await page.evaluate(() => {
        document.querySelector('textarea').value = 'A的更新草稿';
        window.__ytSession.saveNow();
        window.context.chatId = 'B';
        window.events.chat_id_changed.forEach(callback => callback());
    });
    await page.waitForFunction(() => window.__ytSession.state().restoredFor.endsWith('|B'));
    await page.evaluate(() => {
        document.querySelector('textarea').value = 'B的草稿';
        window.__ytSession.saveNow();
        window.__ytSession.ack(window.records[0].requestId, false);
    });
    await page.waitForFunction(() => window.records.length === 2);
    assert.equal(await page.evaluate(() => window.records[1].draft.length), 30000);
    await page.evaluate(() => window.__ytSession.ack(window.records[1].requestId, true));
    await page.waitForFunction(() => window.records.length === 3);
    assert.equal(await page.evaluate(() => window.records[2].draft), 'A的更新草稿');
    assert.equal(await page.evaluate(() => window.records[2].chatId), 'A');
    await page.evaluate(() => window.__ytSession.ack(window.records[2].requestId, true));
    await page.waitForFunction(() => window.records.length === 4);
    assert.equal(await page.evaluate(() => window.records[3].draft), 'B的草稿');
    assert.equal(await page.evaluate(() => window.records[3].chatId), 'B');
    await page.evaluate(() => {
        window.__ytSession.ack(window.records[3].requestId, true);
        document.querySelector('textarea').value = '长'.repeat(30000);
        window.__ytSession.saveNow();
    });
    await page.waitForFunction(() => window.records.length === 5);
    await page.evaluate(() => {
        window.__ytSession.ack(window.records[4].requestId, true);
        document.querySelector('textarea').value = '长'.repeat(29999) + '尾';
        window.__ytSession.saveNow();
    });
    assert.equal(await page.evaluate(() => window.records.length), 6);
    assert.equal(await page.evaluate(() => window.records[5].draft.at(-1)), '尾');
    console.log('PASS 10 draft checks: complete text, stable avatar, failure retry, original target, old/new pending drafts and equal-length tail edits');
} finally { await browser.close(); }
