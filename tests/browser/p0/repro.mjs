'use strict';
/*
 * P0 repro: tablet console -> switch one opening -> are the console buttons still alive?
 * Usage: node tests/browser/p0/repro.mjs [--viewport 768x1024] [--slow-save 3000] [--switches 5] [--json]
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const PW = process.env.PLAYWRIGHT_CORE || 'C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core';
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const flag = name => args.includes('--' + name);
const [vw, vh] = (opt('viewport', '768x1024')).split('x').map(Number);
const slowSave = Number(opt('slow-save', '0'));
const switchCount = Number(opt('switches', '1'));
const doubleTap = flag('double-tap');
const skipReload = flag('skip-reload');

const { chromium } = await import(new URL('file://' + PW.replace(/\\/g, '/') + '/index.mjs'));

const srv = spawn(process.execPath, [path.join(__dirname, 'server.cjs')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
const port = await new Promise((resolve, reject) => {
  let buf = '';
  srv.stdout.on('data', d => { buf += d; const m = buf.match(/\{"port":(\d+)\}/); if (m) resolve(Number(m[1])); });
  srv.stderr.on('data', d => process.stderr.write('[server] ' + d));
  setTimeout(() => reject(new Error('server did not start')), 10000);
});

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e && (e.stack || e.message))));
page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
page.on('response', r => { if (r.status() >= 400) pageErrors.push('HTTP ' + r.status() + ' ' + r.url()); });

const result = { viewport: `${vw}x${vh}`, steps: [], ok: false, checks: {} };

async function snapshot(label) {
  const dom = await page.evaluate(() => {
    const roots = [...document.querySelectorAll('#ark-ui-root')];
    const root = roots[roots.length - 1];
    const close = root && root.querySelector('.ark-console-close');
    const probe = close ? (() => {
      const r = close.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return { top: hit ? (hit.id || hit.className || hit.tagName) : null, inside: !!(hit && close.contains(hit)), w: Math.round(r.width), h: Math.round(r.height) };
    })() : null;
    return {
      roots: roots.length,
      displays: roots.map(r => getComputedStyle(r).display),
      rootRect: root ? { w: Math.round(root.getBoundingClientRect().width), h: Math.round(root.getBoundingClientRect().height) } : null,
      hasStartupMount: !!document.querySelector('.ark-startup-mount-point'),
      hasReturnMount: !!document.querySelector('.ark-return-btn-mount-point'),
      startupCards: document.querySelectorAll('.ark-startup-mount-point .opening-card').length,
      probe,
      mesText: ((document.querySelector('.mes[mesid="0"] .mes_text') || {}).textContent || '').slice(0, 40),
      loadingOverlay: !!document.querySelector('.ark-story-loading'),
      errors: ((window.__harness && window.__harness.errors) || []).slice(-5),
      recent: ((window.__harness && window.__harness.logs) || []).slice(-8).map(l => l.kind)
    };
  });
  result.steps.push({ label, ...dom });
  return dom;
}

async function openConsole() {
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('ark:system-toggle')));
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const r = [...document.querySelectorAll('#ark-ui-root')].pop();
    return r ? getComputedStyle(r).display : 'missing';
  });
}

async function clickClose() {
  await page.locator('#ark-ui-root .ark-console-close').last().click({ timeout: 4000 });
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const r = [...document.querySelectorAll('#ark-ui-root')].pop();
    return r ? getComputedStyle(r).display : 'missing';
  });
}

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__harness && window.__harness.book.length > 0, null, { timeout: 30000 });
  if (slowSave) await page.evaluate(ms => { window.__harness.saveDelayMs = ms; }, slowSave);
  if (skipReload) await page.evaluate(() => { window.__harness.reloadSkipWhileBusy = true; window.__harness.busy = true; });
  await page.waitForFunction(() => !!document.querySelector('#ark-ui-root'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await snapshot('boot');

  // 1. Open the console from the quick-reply toggle, then close it with its own button.
  const opened = await openConsole();
  await snapshot('console-opened');
  result.checks.opensOnToggle = opened !== 'none';
  const closed = await clickClose();
  result.checks.closesBeforeSwitch = closed === 'none';

  // 2. Switch openings from the card's startup page.
  const cardInfo = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ark-startup-mount-point .opening-card')];
    return { count: cards.length, titles: cards.slice(0, 4).map(c => c.textContent.trim().slice(0, 20)) };
  });
  result.cards = cardInfo;

  for (let i = 0; i < switchCount; i++) {
    const idx = 1 + (i % Math.max(1, Math.min(3, cardInfo.count - 1)));
    const card = page.locator('.ark-startup-mount-point .opening-card').nth(idx);
    await card.scrollIntoViewIfNeeded();
    await card.click({ timeout: 8000 });
    if (doubleTap) { await page.waitForTimeout(250); await page.evaluate(() => { const c = document.querySelectorAll('.ark-startup-mount-point .opening-card')[2]; if (c) c.click(); }).catch(() => {}); }
    await page.waitForTimeout(slowSave ? slowSave + 1500 : 2000);
    const s = await snapshot('after-switch-' + (i + 1));
    result.checks['switched' + (i + 1)] = !s.hasStartupMount;
  }

  const afterSwitch = await snapshot('settled');

  // 3. Console must still work: open, switch tab, close.
  let reopened = null;
  try { reopened = await openConsole(); } catch (e) { reopened = 'open-failed: ' + e.message.split('\n')[0]; }
  await snapshot('console-after-switch');
  result.checks.reopensAfterSwitch = reopened;

  let tab = null;
  try {
    const btn = page.locator('#ark-ui-root .ark-console-footer nav button').nth(1);
    await btn.click({ timeout: 4000 });
    await page.waitForTimeout(300);
    tab = await page.evaluate(() => {
      const root = [...document.querySelectorAll('#ark-ui-root')].pop();
      const active = root.querySelector('.ark-console-footer nav [aria-current="page"], .ark-console-footer nav .active, .ark-console-footer nav button[aria-selected="true"]');
      return { active: active ? active.textContent.trim() : null, contentLen: ((root.querySelector('.ark-console-content') || {}).textContent || '').length };
    });
  } catch (e) { tab = 'tab-failed: ' + e.message.split('\n')[0]; }
  result.checks.tabAfterSwitch = tab;

  let closed2 = null;
  try { closed2 = await clickClose(); } catch (e) { closed2 = 'close-failed: ' + e.message.split('\n')[0]; }
  result.checks.closesAfterSwitch = closed2;

  result.harness = await page.evaluate(() => ({
    reloadCount: __harness.reloadCount, saveCount: __harness.saveCount, bookWrites: __harness.bookWrites,
    lastBookWriteMs: __harness.lastBookWriteMs, printCount: __harness.printCount,
    swipe: SillyTavern.chat[0] && SillyTavern.chat[0].swipe_id,
    errors: __harness.errors.slice(-8), logs: __harness.logs.slice(-26), toasts: __toasts.slice(-8)
  }));
  result.pageErrors = pageErrors.slice(-10);
  result.ok = true;
} catch (e) {
  result.fatal = String(e && e.stack || e);
  result.pageErrors = pageErrors.slice(-10);
} finally {
  if (flag('json')) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else {
    console.log('viewport', result.viewport, 'ok', result.ok, 'cards', result.cards);
    (result.steps || []).forEach(s => console.log(JSON.stringify({ label: s.label, roots: s.roots, displays: s.displays, rect: s.rootRect, startup: s.hasStartupMount, ret: s.hasReturnMount, cards: s.startupCards, probe: s.probe, loading: s.loadingOverlay })));
    console.log('checks', JSON.stringify(result.checks, null, 1));
    console.log('harness', JSON.stringify(result.harness, null, 1));
    console.log('pageErrors', JSON.stringify(result.pageErrors, null, 1));
    if (result.fatal) console.log('FATAL', result.fatal);
  }
  await browser.close();
  srv.kill();
}
