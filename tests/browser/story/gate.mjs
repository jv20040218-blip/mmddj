'use strict';
/*
 * Story tab gate: four main experience entries, arc preview with three sections,
 * one full spine per story (route display), Babel five entries, chapter continuation.
 *   node tests/browser/story/gate.mjs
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
const context = await browser.newContext({ viewport: { width: 900, height: 1000 }, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e && (e.stack || e.message)).slice(0, 400)));
page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 260)); });

try {
  await page.goto(`http://127.0.0.1:${port}/tests/browser/story/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });

  // main catalog = four experience entries
  const main = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ark-story-arc')];
    return {
      titles: cards.map(c => c.querySelector('.ark-story-storytitle').textContent.trim()),
      count: cards.length,
      legacyFolders: [...document.querySelectorAll('.ark-story-source-details summary')].map(s => s.textContent)
    };
  });
  assert('S1 main catalog has exactly four arc cards', main.count === 4, { count: main.count, titles: main.titles });
  assert('S2 titles are snowfield + three arcs',
    main.titles[0].includes('雪原') && main.titles[1].includes('整合运动') && main.titles[2].includes('伦蒂尼姆') && main.titles[3].includes('战后'),
    main.titles);
  assert('S3 per-chapter legacy list is folded, not flat', main.legacyFolders.some(t => /按章查看/.test(t)), { summaries: main.legacyFolders.slice(0, 3) });

  // arc preview
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ark-story-arc')];
    cards[1].querySelector('button').click();
  });
  await page.waitForTimeout(300);
  const preview = await page.evaluate(() => {
    const sec = document.querySelector('.ark-story-preview');
    const tabs = [...(sec ? sec.querySelectorAll('summary,h4') : [])].map(s => s.textContent);
    return {
      title: (sec && sec.querySelector('h3') || {}).textContent,
      tabs,
      chapters: (sec ? sec.querySelectorAll('.ark-story-spine') : []).length,
      buttons: [...(sec ? sec.querySelectorAll('button') : [])].map(b => b.textContent.trim())
    };
  });
  assert('S4 arc preview shows spine and summary', preview.tabs.some(t => /篇章摘要/.test(t)) && preview.tabs.some(t => /游戏顺序总线/.test(t)), preview.tabs);
  assert('S5 preview lists chapters of the arc', preview.chapters >= 9, { chapters: preview.chapters });
  assert('S6 preview offers enter and continue actions', preview.buttons.some(t => /进入/.test(t)), preview.buttons);

  // enter the arc, then jump to the last scene of chapter 1 and continue
  const flow = await page.evaluate(async () => {
    const r = await window.__adapter.enterArc('arc_main_01_08');
    const p0 = window.__runtime.arcProgress(window.__getState(), 'arc_main_01_08');
    const first = window.__runtime.arcRefs('arc_main_01_08')[0];
    const route = window.__runtime.data.routeById[first.route_id];
    window.__adapter.jumpToScene(first.route_id, route.ordered_scene_ids[route.ordered_scene_ids.length - 1]);
    const p1 = window.__runtime.arcProgress(window.__getState(), 'arc_main_01_08');
    const adv = window.__adapter.advanceArc('arc_main_01_08');
    const p2 = window.__runtime.arcProgress(window.__getState(), 'arc_main_01_08');
    return { enter: r.ok, inside0: p0.inside, ref0: p1.ref_index, atEnd: p1.at_ref_end, next: p1.next_ref && p1.next_ref.route_id, adv: adv.ok, ref1: p2.ref_index, calls: window.__calls.length };
  });
  assert('S7 entering the arc lands on chapter 1', flow.enter === true && flow.ref0 === 0, flow);
  assert('S8 chapter end exposes the next chapter', flow.atEnd === true && !!flow.next, flow);
  assert('S9 continue advances to the next chapter inside the arc', flow.adv === true && flow.ref1 === 1, flow);
  await page.getByRole('button', { name: '当前剧情', exact: true }).click();
  const simple = await page.evaluate(() => ({
    jump: document.querySelector('.ark-story-scene-picker h3')?.textContent,
    segment: !!document.querySelector('select[aria-label="当前段"]'),
    read: [...document.querySelectorAll('button')].some(b => b.textContent.includes('自由阅读本幕')),
    skip: [...document.querySelectorAll('button')].some(b => /跳过本段|跳过本幕/.test(b.textContent)),
    news: !!document.querySelector('.ark-ss-news')
  }));
  assert('S16 unified jump, whole-scene reading and no event news are shown',
    simple.jump === '跳转剧情' && !simple.segment && simple.read && !simple.skip && !simple.news, simple);
  await page.getByRole('button',{name:'暂停自动推进'}).click();
  assert('paused control allows resume', await page.getByRole('button',{name:'恢复自动推进'}).isVisible());
  const target = await page.locator('select[aria-label="跳转目标幕"]').inputValue();
  await page.getByRole('button', { name: '确认跳转', exact: true }).click();
  const actual = await page.evaluate(() => window.__getState().active_route.scene_id);
  assert('S17 confirmed jump reaches the selected scene', actual === target, { actual, target });

  // country path -> Babel exactly five entries
  const babel = await page.evaluate(() => {
    const pages = [...document.querySelectorAll('.ark-story-routes button')];
    const catalog = pages.find(b => b.textContent.includes('剧情目录'));
    if (catalog) catalog.click();
    const btns = [...document.querySelectorAll('.ark-story-routes button')];
    const side = btns.find(b => b.textContent.includes('支线'));
    if (side) side.click();
    return new Promise(resolve => setTimeout(() => {
      const groups = [...document.querySelectorAll('.ark-story-era-label')].map(b => b.textContent);
      const kaz = [...document.querySelectorAll('.ark-story-era-label')].find(b => /卡兹戴尔/.test(b.textContent));
      if (kaz) kaz.click();
      setTimeout(() => {
        const entry = [...document.querySelectorAll('.ark-story-storytitle')].find(b => /巴别塔/.test(b.textContent));
        if (entry) entry.click();
        setTimeout(() => {
          const routes = [...document.querySelectorAll('.ark-story-routeentry > button')].map(b => b.textContent.trim());
          const folds = [...document.querySelectorAll('.ark-story-routeentry > details > summary')].map(s => s.textContent);
          const foldText = [...document.querySelectorAll('.ark-story-perspectives')].map(d => d.textContent).join(' ');
          resolve({ groups: groups.slice(0, 6), hasKazdel: !!kaz, hasBabel: !!entry, routes, folds, foldText });
        }, 200);
      }, 200);
    }, 200));
  });
  assert('S10 side catalog reaches 卡兹戴尔 → 巴别塔', babel.hasKazdel && babel.hasBabel, { hasKazdel: babel.hasKazdel, hasBabel: babel.hasBabel });
  assert('S11 Babel shows one primary entry', babel.routes.filter(t => /游戏顺序总线/.test(t)).length === 1, { routes: babel.routes });
  assert('S12 Babel perspectives are shown together', /特蕾西娅/.test(babel.foldText || '') && /凯尔希/.test(babel.foldText || ''), { folds: babel.folds });

  // route display: a many-route story shows one primary + folded extras
  const others = await page.evaluate(() => {
    const pages = [...document.querySelectorAll('.ark-story-routes button')];
    const catalog = pages.find(b => b.textContent.includes('剧情目录'));
    if (catalog) catalog.click();
    const btns = [...document.querySelectorAll('.ark-story-routes button')];
    const side = btns.find(b => b.textContent.includes('支线'));
    if (side) side.click();
    return new Promise(resolve => setTimeout(() => {
      const ursus = [...document.querySelectorAll('.ark-story-era-label')].find(b => /乌萨斯/.test(b.textContent));
      if (ursus) ursus.click();
      setTimeout(() => {
        const entry = [...document.querySelectorAll('.ark-story-storytitle')].find(b => /时间啊/.test(b.textContent));
        if (entry) entry.click();
        setTimeout(() => {
          const routes = [...document.querySelectorAll('.ark-story-routeentry > button')].map(b => b.textContent.trim());
          const folds = [...document.querySelectorAll('.ark-story-routeentry > details > summary')].map(s => s.textContent);
          const foldText = [...document.querySelectorAll('.ark-story-perspectives')].map(d => d.textContent).join(' ');
          const grid = document.querySelector('.ark-story-perspectives')?.textContent || '';
          const old = document.querySelector('.ark-story-routeentry details');
          resolve({ hasUrsus: !!ursus, hasEntry: !!entry, routes, folds, grid, folded: old && !old.open });
        }, 200);
      }, 200);
    }, 200));
  });
  assert('S13 时间啊向前 reachable from its country', others.hasUrsus && others.hasEntry, { hasUrsus: others.hasUrsus, hasEntry: others.hasEntry });
  assert('S14 one primary spine instead of dozens of flat routes', others.routes.filter(t => /游戏顺序总线/.test(t)).length === 1 && others.routes.length === 1 && others.routes[0].includes('136幕'), { routes: others.routes });
  assert('S15 old/compat routes stay reachable in the advanced fold', others.folded && others.folds.some(t => /旧线路/.test(t)) && ['塔露拉','赫拉格'].every(n => others.grid.includes(n)), { folds: others.folds });
  await page.evaluate(()=>{
    window.__fullReads=0;
    const original=window.__runtime.corpusFullText;
    window.__runtime.corpusFullText=(...a)=>{window.__fullReads++;return original(...a);};
  });
  await page.setViewportSize({width:533,height:723});
  await page.screenshot({path:path.join(ROOT,'../ui-chapter-533.png')});
  await page.locator('.ark-story-routeentry > button').first().click();
  assert('full preview shows all 136 summaries',await page.locator('.ark-story-preview-scene').count()===136);
  assert('preview does not load long originals',await page.evaluate(()=>window.__fullReads)===0);
  await page.locator('.ark-story-preview-scene summary').first().click();
  await page.waitForTimeout(100);
  assert('expanding one scene loads exactly one original',await page.evaluate(()=>window.__fullReads)===1);
  await page.locator('.ark-story-preview-scene').last().getByRole('button',{name:'选择此幕',exact:true}).click();
  assert('chosen last scene has explicit enter action',await page.getByRole('button',{name:'从第 136 幕进入（不自动生成）',exact:true}).count()===1);
  await page.evaluate(()=>{document.querySelector('.ark-story-tab').scrollTop=0;});
  await page.screenshot({path:path.join(ROOT,'../ui-preview-533.png')});
  assert('tablet preview has no horizontal overflow',await page.evaluate(()=>document.querySelector('.ark-story-tab').scrollWidth<=533));

} catch (e) {
  assert('gate completed', false, String(e && e.message).slice(0, 400));
} finally {
  if (errors.length) assert('no page errors', false, errors.slice(0, 3));
  await browser.close();
  srv.kill();
}

const passed = results.filter(r => r.ok).length;
if (flag('json')) process.stdout.write(JSON.stringify({ total: results.length, passed, results }, null, 1) + '\n');
else console.log(`\n${passed}/${results.length} assertions passed`);
process.exit(passed === results.length ? 0 : 1);
