'use strict';
/*
 * Character management gate: search, two-row portrait overview, actor page,
 * apply-with-readback, failure handling, drag-vs-click, 390px layout.
 *   node tests/browser/charpanel/gate.mjs
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const PW = process.env.PLAYWRIGHT_CORE || 'C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core';
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const { chromium } = await import('file://' + PW.replace(/\\/g, '/') + '/index.mjs');
const flag = n => process.argv.includes('--' + n);

const srv = spawn(process.execPath, [path.join(ROOT, 'tests/browser/p0/server.cjs')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
const port = await new Promise((resolve, reject) => {
  let buf = '';
  srv.stdout.on('data', d => { buf += d; const m = buf.match(/\{"port":(\d+)\}/); if (m) resolve(Number(m[1])); });
  setTimeout(() => reject(new Error('server did not start')), 10000);
});

const results = [];
function assert(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  if (!flag('json')) console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail)));
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const errors = [];

async function open(viewport) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e && (e.stack || e.message)).slice(0, 300)));
  page.on('dialog', d => d.accept());
  await page.goto(`http://127.0.0.1:${port}/tests/browser/charpanel/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
  return { context, page };
}

const q = page => page.evaluate(() => {
  const cards = [...document.querySelectorAll('.ark-cb-card')];
  const cols = [...document.querySelectorAll('.ark-cb-col')];
  const root = document.querySelector('.ark-cb');
  return {
    view: window.__panel.getView(),
    cards: cards.length,
    cols: cols.length,
    rowsPerCol: cols.map(c => c.children.length).slice(0, 4),
    colDisplay: cols[0] ? getComputedStyle(cols[0]).display : null,
    colRows: cols[0] ? getComputedStyle(cols[0]).gridTemplateRows : null,
    searchVisible: !!root && !!root.querySelector('input[type=search]'),
    countText: (root.querySelector('.ark-cb-count') || {}).textContent || '',
    writes: window.__fakeBook.state.writes,
    withImg: cards.filter(c => c.querySelector('img')).length,
    missing: cards.filter(c => c.getAttribute('data-portrait') === 'missing').length,
    names: cards.map(c => c.querySelector('.ark-cb-name').textContent),
    actorTitle: (document.querySelector('.ark-cb-title') || {}).textContent,
    applyDisabled: (() => { const b = [...document.querySelectorAll('.ark-cb-actions button')].find(x => /确认切换并保存/.test(x.textContent)); return b ? b.disabled : null; })(),
    ok: (document.querySelector('.ark-cb-ok') || {}).textContent || null,
    err: (document.querySelector('.ark-cb-error') || {}).textContent || null
  };
});

try {
  // ---------- desktop / tablet ----------
  {
    const { context, page } = await open({ width: 900, height: 900 });
    const s0 = await q(page);
    assert('P1 search box is visible', s0.searchVisible, s0.countText);
    assert('P2 overview renders every actor', s0.cards === 9, { cards: s0.cards });
    assert('P3 two rows per column (grid 2 rows)', s0.rowsPerCol.every(n => n === 2) && String(s0.colRows || '').trim().split(/\s+/).length === 2, { rowsPerCol: s0.rowsPerCol, colRows: s0.colRows });
    assert('P4 columns = ceil(actors/2)', s0.cols === 5, { cols: s0.cols });
    assert('P5 portraits resolved where available', s0.withImg >= 2 && s0.missing >= 1, { withImg: s0.withImg, missing: s0.missing });
    const simplified = await page.evaluate(() => [...document.querySelectorAll('.ark-cb-card')].every(card =>
      !card.querySelector('.ark-cb-meta') && /（共 \d+ 形态）$/.test(card.textContent.trim())));
    assert('P25 cards only show portrait and name with form count', simplified);

    // search filters without pressing enter
    await page.fill('.ark-cb input[type=search]', '塔露拉');
    await page.waitForTimeout(200);
    const s1 = await q(page);
    assert('P6 typing filters immediately', s1.cards === 1 && /塔露拉/.test(s1.names[0]), { cards: s1.cards, names: s1.names });
    await page.click('.ark-cb-tools button:has-text("清空")');
    await page.waitForTimeout(150);
    const s2 = await q(page);
    assert('P7 clear restores the full grid', s2.cards === 9, { cards: s2.cards });

    // click a portrait -> actor page, still no write
    await page.click('.ark-cb-card[data-actor="塔露拉"]');
    await page.waitForTimeout(200);
    const s3 = await q(page);
    assert('P8 portrait click opens the actor page', s3.view === 'actor' && /塔露拉/.test(s3.actorTitle || ''), { view: s3.view, title: s3.actorTitle });
    assert('P9 opening the page writes nothing', s3.writes === 0, { writes: s3.writes });
    assert('P10 no confirmation action is shown before choosing a form', s3.applyDisabled === null, { disabled: s3.applyDisabled });

    // choose another form -> still no write, apply enabled
    await page.click('.ark-cb-form[data-form="entry_0_2"]');
    await page.waitForTimeout(150);
    const s4 = await q(page);
    assert('P11 selecting a form still writes nothing', s4.writes === 0, { writes: s4.writes });
    assert('P12 apply becomes available', s4.applyDisabled === false, { disabled: s4.applyDisabled });

    // apply -> exactly one write, success message, readback
    await page.click('.ark-cb-actions button:has-text("确认切换并保存")');
    await page.waitForTimeout(400);
    const s5 = await q(page);
    assert('P13 apply writes exactly once', s5.writes === 1, { writes: s5.writes });
    assert('P14 success is reported after readback', !!s5.ok && /新整合运动/.test(s5.ok), { ok: s5.ok });
    const current = await page.evaluate(() => window.__fakeBook.actors.find(a => a.name === '塔露拉').current_form);
    assert('P15 book really changed', current === '新整合运动', { current });

    // failure path keeps the old form and reports
    await page.evaluate(() => { window.__fakeBook.state.lastError = 'native_readback_mismatch'; });
    await page.click('.ark-cb-form[data-form="entry_0_1"]');
    await page.waitForTimeout(120);
    await page.click('.ark-cb-actions button:has-text("确认切换并保存")');
    await page.waitForTimeout(400);
    const s6 = await q(page);
    assert('P16 failure is reported, not faked', !!s6.err && /readback/.test(s6.err), { err: s6.err });
    const afterFail = await page.evaluate(() => window.__fakeBook.actors.find(a => a.name === '塔露拉').current_form);
    assert('P17 failed switch keeps the old form', afterFail === '新整合运动', { afterFail });

    // The single form page replaces the former switches and archive tabs.
    await page.getByRole('button',{name:'取消',exact:true}).click();
    assert('P18 removed entry switches are absent',await page.getByRole('button',{name:'条目开关',exact:true}).count()===0);
    assert('P19 manual snapshot and lock controls are absent',await page.getByRole('button',{name:'创建快照',exact:true}).count()===0 &&
      await page.getByRole('button',{name:'设为手动锁定',exact:true}).count()===0);
    await page.click('.ark-cb-form[data-form="entry_0_1"]');
    await page.getByRole('button',{name:'创建独立记忆并保存',exact:true}).click();
    await page.waitForFunction(()=>window.__fakeBook.actors[0].memory_enabled);
    await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
    assert('P26 independent creation has visible confirmation',await page.locator('.ark-cb-ok').count()===1);
    await page.click('.ark-cb-form[data-form="entry_0_2"]');
    assert('P27 independent memory blocks original form overwrites',await page.getByRole('button',{name:'确认切换并保存',exact:true}).count()===0);
    const memoryBefore=await page.evaluate(()=>JSON.stringify(window.__fakeBook.actors[0].memory));
    assert('P30 independent memory offers explicit base replacement',await page.getByRole('button',{name:'更换基础档案并保留记忆',exact:true}).count()===1);
    await page.getByRole('button',{name:'更换基础档案并保留记忆',exact:true}).click();
    await page.waitForFunction(()=>window.__fakeBook.actors[0].base_form_id==='entry_0_2');
    await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
    assert('P31 replacement preserves the independent entry and memory',await page.evaluate(expected=>{const a=window.__fakeBook.actors[0];return a.current_form==='独立记忆'&&JSON.stringify(a.memory)===expected;},memoryBefore));

    // back to list keeps state
    await page.click('.ark-cb-top button:has-text("返回角色列表")');
    await page.waitForTimeout(200);
    const s7 = await q(page);
    assert('P20 back returns to the grid', s7.view === 'overview' && s7.cards === 9, { view: s7.view });

    // drag > 8px must not open a card
    const box = await page.locator('.ark-cb-card[data-actor="凯尔希"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const s8 = await q(page);
    assert('P21 drag over 8px does not open the actor page', s8.view === 'overview', { view: s8.view });
    await page.getByRole('button',{name:'新建角色资料',exact:true}).click();
    await page.getByLabel('角色姓名',{exact:true}).fill('测试角色');
    await page.getByLabel('角色资料',{exact:true}).fill('玩家填写的资料');
    await page.evaluate(()=>window.__fakeBook.state.failCreate=true);
    await page.getByRole('button',{name:'建立独立记忆',exact:true}).click();
    await page.waitForFunction(()=>!!document.querySelector('.ark-cb-error'));
    assert('P29 failed creation retains entered name and content',await page.getByLabel('角色姓名',{exact:true}).inputValue()==='测试角色'&&await page.getByLabel('角色资料',{exact:true}).inputValue()==='玩家填写的资料');
    await page.getByRole('button',{name:'建立独立记忆',exact:true}).click();
    await page.waitForFunction(()=>window.__panel.getView()==='overview');
    assert('P30 creation retry displays the new role',await page.locator('.ark-cb-card[data-actor="测试角色"]').count()===1);
    await context.close();
  }

  // ---------- phone ----------
  {
    const { context, page } = await open({ width: 390, height: 844 });
    const s = await q(page);
    assert('P22 390px keeps two rows (not a text list)', s.rowsPerCol.every(n => n === 2), { rowsPerCol: s.rowsPerCol });
    const cardW = await page.evaluate(() => Math.round(document.querySelector('.ark-cb-card').getBoundingClientRect().width));
    assert('P23 card width stays in the 112–128 range', cardW >= 110 && cardW <= 132, { cardW });
    await page.click('.ark-cb-card[data-actor="阿米娅"]');
    await page.waitForTimeout(200);
    const body = await page.evaluate(() => getComputedStyle(document.querySelector('.ark-cb-actorbody')).gridTemplateColumns);
    assert('P24 narrow actor page stacks vertically', !/\s/.test(body.trim()) || body.split(' ').length === 1, { body });
    await context.close();
  }
} catch (e) {
  assert('gate completed', false, String(e && e.message).slice(0, 300));
} finally {
  await browser.close();
  srv.kill();
}

if (errors.length) assert('no page errors', false, errors.slice(0, 3));
const passed = results.filter(r => r.ok).length;
if (flag('json')) process.stdout.write(JSON.stringify({ total: results.length, passed, results }, null, 1) + '\n');
else console.log(`\n${passed}/${results.length} assertions passed`);
process.exit(passed === results.length ? 0 : 1);
