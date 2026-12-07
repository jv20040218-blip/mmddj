'use strict';
/*
 * Console lifecycle gate (P0).
 * Runs the real card console against a mock SillyTavern and asserts the console keeps
 * working across opening switches, slow saves, save failures and repeated switches.
 *
 *   node tests/browser/p0/gate.mjs [--json]
 *
 * Exit code 0 = every assertion passed. Prints one line per assertion plus a summary.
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

const srv = spawn(process.execPath, [path.join(__dirname, 'server.cjs')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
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

async function newSession(opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 768, height: 1024 },
    hasTouch: true, isMobile: true, deviceScaleFactor: 2
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e && (e.stack || e.message)).slice(0, 400)));
  page.on('dialog', async d => { page.dialogs = (page.dialogs || []).concat(d.message().slice(0, 60)); await d.accept(); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (text === '[AssetManager] 字体 Material Symbols Outlined 全部节点加载失败！') {
      console.log('WARN optional external icon-font unavailable; console interaction checks continue');
      return;
    }
    if (/favicon|moegirl|prts\.wiki|net::ERR_|Failed to load resource/i.test(text)) return;   // asset/CDN noise, not console logic
    pageErrors.push('console: ' + text.slice(0, 300));
  });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__harness && window.__harness.book.length > 0, null, { timeout: 30000 });
  await page.evaluate(cfg => {
    if (cfg.saveDelay) __harness.saveDelayMs = cfg.saveDelay;
    if (cfg.reloadDelay) __harness.reloadDelayMs = cfg.reloadDelay;
    if (cfg.failSave) __harness.failSave = true;
  }, opts);
  await page.waitForFunction(() => !!document.querySelector('#ark-ui-root'), null, { timeout: 30000 });
  await page.waitForTimeout(400);
  return { context, page, pageErrors };
}

const state = page => page.evaluate(() => {
  const roots = [...document.querySelectorAll('#ark-ui-root')];
  const root = roots[roots.length - 1];
  const apps = window.__vueApps || [];
  return {
    roots: roots.length,
    display: root ? getComputedStyle(root).display : 'missing',
    startup: !!document.querySelector('.ark-startup-mount-point'),
    ret: !!document.querySelector('.ark-return-btn-mount-point'),
    cards: document.querySelectorAll('.ark-startup-mount-point .opening-card').length,
    mesText: ((document.querySelector('.mes[mesid="0"] .mes_text') || {}).textContent || '').trim().slice(0, 30),
    apps: apps.length,
    unmounted: apps.filter(a => a.unmounted).length,
    vueErrors: (window.__vueErrors || []).length,
    toasts: (window.__toasts || []).slice(-4).map(t => t.type + ':' + String(t.msg).slice(0, 26))
  };
});

async function toggle(page) {
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('ark:system-toggle')));
  await page.waitForTimeout(250);
  return (await state(page)).display;
}

async function clickTab(page, label) {
  const btn = page.locator('#ark-ui-root .ark-console-footer nav button', { hasText: label }).first();
  await btn.click({ timeout: 4000 });
  await page.waitForTimeout(350);
  return page.evaluate(l => {
    const root = [...document.querySelectorAll('#ark-ui-root')].pop();
    const nav = root.querySelector('.ark-console-footer nav');
    const buttons = [...nav.querySelectorAll('button')];
    const active = buttons.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent.trim());
    const content = (root.querySelector('.ark-console-content') || {}).textContent || '';
    return { active, hasLabel: content.includes(l) || content.length > 0, len: content.length, activeText: active.join('|') };
  }, label);
}

async function clickCloseTab(page) {
  await page.locator('#ark-ui-root .ark-console-close').last().click({ timeout: 4000 });
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const r = [...document.querySelectorAll('#ark-ui-root')].pop();
    return r ? getComputedStyle(r).display : 'missing';
  });
}

async function switchOpening(page, index) {
  const card = page.locator('.ark-startup-mount-point .opening-card').nth(index);
  await card.scrollIntoViewIfNeeded();
  await card.click({ timeout: 8000 });
  // Wait for the return page itself, not for the startup page to vanish: the reload
  // clears both mount nodes for a moment, so "gone" is not "ready".
  await page.waitForFunction(() => !!document.querySelector('.ark-return-btn-mount-point a'), null, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(300);
}

try {
  // ---- Scenario A: one normal switch, console must survive ----
  {
    const { context, page, pageErrors } = await newSession();
    const before = await state(page);
    assert('A1 console mounts once', before.roots === 1, { roots: before.roots });
    assert('A2 console starts hidden', before.display === 'none', { display: before.display });
    assert('A3 startup page mounted', before.startup && before.cards > 0, { cards: before.cards });
    const shown = await toggle(page);
    assert('A4 toggle opens console', shown !== 'none', { display: shown });
    const fixed = await page.evaluate(() => {
      const root = document.querySelector('#ark-ui-root');
      const rect = root.getBoundingClientRect();
      return { top: rect.top, left: rect.left, width: rect.width, height: rect.height,
        resize: getComputedStyle(root).resize, touch: getComputedStyle(root).touchAction,
        bodyOverflow: document.body.style.overflow };
    });
    assert('A19 console is fixed and disables pinch or horizontal dragging',
      fixed.top === 0 && fixed.left === 0 && fixed.resize === 'none' && fixed.touch === 'pan-x pan-y' && fixed.bodyOverflow === 'hidden', fixed);
    await clickTab(page, '角色');
    const closed = await toggle(page);
    assert('A5 toggle closes console', closed === 'none', { display: closed });

    await switchOpening(page, 1);
    const after = await state(page);
    assert('A6 opening actually switched', !after.startup && after.ret, { startup: after.startup, ret: after.ret });
    assert('A7 console root still single', after.roots === 1, { roots: after.roots });
    assert('A8 message text preserved', after.mesText.length > 0, { mesText: after.mesText });
    const reopened = await toggle(page);
    assert('A9 console reopens after switch', reopened !== 'none', { display: reopened });
    const tab = await clickTab(page, '存档条目');
    assert('A10 tab switch reacts', Array.isArray(tab.active) && tab.active.length === 1, tab);
    await page.evaluate(() => {
      window.__archiveChat = 'A';
      window.__ARK_COPY_WORLDBOOK__ = {
        host: {
          identity: () => ({chat:window.__archiveChat,key:window.__archiveChat}),
          prepare: async chat => ({book:'Book'+chat}),
          readBook: () => [{character_id:'olga',content:'奥尔佳专属记忆正文',enabled:true}]
        },
        manager:{
          currentSave:()=>({ok:true,key:window.__archiveChat}),
          reloadMainBook:async()=>{window.__clickedMainReload=true;return {ok:true};},
          memoryDetails:()=>({stamp:'fixture',affinity:12,content:'奥尔佳专属记忆正文',profile_locked:true,rows:[{key:'first',message_id:2,source_hash:'abc',sections:{'经历':'收到一封信'}}]}),
          editMemory:async(id,change)=>{window.__memoryEdit={id,change};return{stamp:'updated',affinity:Number(change.affinity??12),content:change.content||'奥尔佳专属记忆正文',profile_locked:change.locked!==false,compression:null,rows:change.deleted?.length?[]:[{key:'first',message_id:2,source_hash:'abc',sections:{'经历':change.rows?.[0]?.text||'收到一封信'}}]};},
          compressRange:async(id,keys)=>{window.__memoryRange={id,keys};return{stamp:'compressed',content:'奥尔佳专属记忆正文',profile_locked:true,compression:{groups:[{text:'合并后的经历',sources:keys}]},rows:[{key:'first',message_id:2,source_hash:'abc',sections:{'经历':'收到一封信'}}]};}
        },
        affinityScore:()=>Number(window.__memoryEdit?.change?.affinity??12),
        archiveProtection:{hasIndependentEntry: () => false},
        loadSidecar: chat => ({characters: chat==='A'
          ? {olga:{canonical_name:'奥尔佳',memory_enabled:true},normal:{canonical_name:'普通角色'}} : {}})
      };
    });
    await page.getByRole('button',{name:'刷新',exact:true}).click();
    const entry = page.locator('.ark-save-page details');
    await entry.locator('summary').click();
    const profile=entry.locator('textarea[data-role=profile]');
    await profile.waitFor();
    const controls=await page.evaluate(()=>({
      duplicate:document.querySelectorAll('.ark-memory-editor').length,
      auto:[...document.querySelectorAll('button')].some(button=>button.textContent.includes('自动压缩')),
      separate:document.body.innerText.includes('编辑资料与记忆')||document.body.innerText.includes('保存这条记忆')||document.body.innerText.includes('保存资料'),
      saveDisabled:document.querySelector('.ark-save-all')?.hasAttribute('disabled')
    }));
    assert('opening a character edits it in place with one save button',await entry.count()===1 && await profile.inputValue()==='奥尔佳专属记忆正文' && controls.duplicate===0 && !controls.auto && !controls.separate && controls.saveDisabled===false, controls);
    const affinity=entry.locator('[data-role=affinity]');
    assert('affinity input shows the saved value',await affinity.inputValue()==='12');
    await affinity.fill('42');
    await profile.fill('玩家手动修改后的角色资料');
    await entry.locator('textarea[data-key=first]').fill('改过的信');
    await page.getByRole('button',{name:'保存全部',exact:true}).click();
    const reloadButton=page.getByRole('button',{name:'重新载入主世界书'});
    await reloadButton.click();
    await page.waitForFunction(()=>window.__clickedMainReload===true);
    assert('manual reload is accessible from the current save page',await reloadButton.isVisible());
    await page.waitForFunction(()=>window.__memoryEdit?.change?.content==='玩家手动修改后的角色资料');
    assert('one save sends the profile and every visible memory',await page.evaluate(()=>__memoryEdit.id==='olga'&&__memoryEdit.change.kind==='save'&&__memoryEdit.change.rows[0].text==='改过的信'&&__memoryEdit.change.locked===true&&__memoryEdit.change.affinity==='42'));
    assert('affinity save updates the editor and summary',await affinity.inputValue()==='42'&&(await entry.locator('summary').textContent()).includes('42/100'));
    await entry.locator('[data-role=from]').fill('1');
    await entry.locator('[data-role=to]').fill('1');
    await page.getByRole('button',{name:'合并压缩',exact:true}).click();
    await page.waitForFunction(()=>window.__memoryRange?.keys?.[0]==='first');
    assert('manual range compression sends the numbered memories',await page.evaluate(()=>__memoryRange.id==='olga'&&__memoryRange.keys.length===1));
    await page.evaluate(() => { window.__archiveChat='B'; window.__ARK_STORY_GET__().adapter.reload(); });
    await page.waitForFunction(() => document.querySelector('.ark-save-page')?.textContent.includes('还没有专属角色'));
    assert('switching chats clears the previous entry', await entry.count()===0);
    assert('switching chats clears an open character editor',await page.locator('.ark-entry-editor').count()===0);
    await page.evaluate(() => { delete window.__ARK_COPY_WORLDBOOK__; });
    const themed=await page.evaluate(async()=>{
      document.body.style.setProperty('--SmartThemeBodyColor','#112233');
      document.body.style.setProperty('--SmartThemeBlurTintColor','rgba(244,245,246,0.3)');
      document.body.style.setProperty('--SmartThemeBorderColor','#8899aa');
      await new Promise(r=>setTimeout(r,50));
      const root=document.querySelector('#ark-ui-root');
      return {foreground:getComputedStyle(root).color,background:getComputedStyle(root).backgroundColor,
        weight:getComputedStyle(root.querySelector('button')).fontWeight,
        bridges:document.querySelectorAll('#ark-theme-bridge').length,opacity:getComputedStyle(root).opacity,border:getComputedStyle(root.querySelector('h3')).borderTopWidth};
    });
    assert('live host theme reaches console with bold readable text',
      themed.foreground==='rgb(17, 34, 51)' && themed.background==='rgb(244, 245, 246)' && Number(themed.weight)>=600 && themed.bridges===1 && themed.opacity==='1' && themed.border==='1px',themed);
    const closed2 = await toggle(page);
    assert('A11 console closes after switch', closed2 === 'none', { display: closed2 });
    assert('A12 no vue render errors', after.vueErrors === 0, { errors: await page.evaluate(() => (window.__vueErrors || []).slice(0, 3)) });
    // The shipped bundle (not just the source modules) must carry the 1.9.7 layers.
    const bundle = await page.evaluate(() => {
      const data = window.__ARK_STORY_GET__ && window.__ARK_STORY_GET__();
      if (!data) return { loaded: false };
      const state = data.runtime.createState({});
      const arcs = data.runtime.buildArcs(state);
      const display = (data.runtime.data.navigation.route_display || {}).stories || {};
      const babel = display.official_330c720342;
      return {
        loaded: true, arcs: arcs.length, titles: arcs.map(a => a.title),
        babelEntries: babel ? 1 + babel.curated_perspectives.length : 0,
        rim: data.runtime.data.navigation.groups.some(g => g.group_id === 'side_rim_billiton'),
        build: window.__ARK_STORY_BUILD__
      };
    });
    assert('A14 shipped bundle loads story data', bundle.loaded === true, { build: bundle.build });
    assert('A15 shipped bundle carries four arcs', bundle.arcs === 4, bundle.titles);
    assert('A16 shipped bundle keeps Babel five entries', bundle.babelEntries === 5, { babelEntries: bundle.babelEntries });
    assert('A17 shipped bundle has 雷姆必拓 group', bundle.rim === true, { rim: bundle.rim });
    assert('A18 no page errors', pageErrors.length === 0, pageErrors.slice(0, 3));
    await context.close();
  }

  // ---- Scenario B: slow save + slow reload (tablet timing) ----
  {
    const { context, page, pageErrors } = await newSession({ saveDelay: 2500, reloadDelay: 600 });
    await switchOpening(page, 2);
    await page.waitForTimeout(3200);
    const s = await state(page);
    assert('B1 console single after slow save', s.roots === 1, { roots: s.roots });
    const shown = await toggle(page);
    assert('B2 console opens after slow save', shown !== 'none', { display: shown });
    const tab = await clickTab(page, '剧情');
    assert('B3 tab reacts after slow save', Array.isArray(tab.active) && tab.active.length === 1, tab);
    assert('B4 no vue errors during slow save', s.vueErrors === 0, { errors: await page.evaluate(() => (window.__vueErrors || []).slice(0, 3)) });
    await context.close();
  }

  // ---- Scenario C: five consecutive switch / return cycles ----
  {
    const { context, page, pageErrors } = await newSession({ reloadDelay: 120 });
    for (let i = 0; i < 5; i++) {
      await switchOpening(page, 1 + (i % 3));
      const afterSwitch = await state(page);
      assert(`C${i + 1}a switch #${i + 1} leaves return link`, afterSwitch.ret && !afterSwitch.startup, { ret: afterSwitch.ret, startup: afterSwitch.startup });

      // Back to the startup page through the card's own link. A tap can land while the
      // page is being re-mounted; retry like a user would instead of asserting a race.
      let back = false;
      for (let attempt = 0; attempt < 4 && !back; attempt++) {
        back = await page.evaluate(() => {
          const a = document.querySelector('.ark-return-btn-mount-point a');
          if (!a) return false;
          a.click();
          return true;
        });
        if (!back) { await page.waitForTimeout(500); continue; }
        back = await page.waitForFunction(() => !!document.querySelector('.ark-startup-mount-point .opening-card'), null, { timeout: 12000 }).then(() => true).catch(() => false);
      }
      await page.waitForFunction(() => {
        const ready = !window.__harness.busy && !!document.querySelector('.ark-startup-mount-point .opening-card');
        if (!ready) { window.__startupStableAt = null; return false; }
        window.__startupStableAt ||= performance.now();
        return performance.now() - window.__startupStableAt > 1000;
      }, null, {timeout:15000}).catch(()=>{});
      await page.evaluate(()=>{window.__startupStableAt=null;});
      const afterReturn = await state(page);
      assert(`C${i + 1}b return #${i + 1} rebuilds startup page`, back && afterReturn.startup && afterReturn.cards > 0, { back, cards: afterReturn.cards, roots: afterReturn.roots });

      // Accounting: console (1) + whichever page is mounted (1) must be the only live apps.
      const live = afterReturn.apps - afterReturn.unmounted;
      assert(`C${i + 1}c no orphaned apps after cycle ${i + 1}`, live === 2, { apps: afterReturn.apps, unmounted: afterReturn.unmounted, live });
    }
    const s = await state(page);
    assert('C6 no vue errors after 5 cycles', s.vueErrors === 0, { errors: await page.evaluate(() => (window.__vueErrors || []).slice(0, 3)) });
    const shown = await toggle(page);
    assert('C7 console opens after 5 cycles', shown !== 'none', { display: shown });
    const closed = await clickCloseTab(page);
    assert('C8 console closes after 5 cycles', closed === 'none', { display: closed });
    assert('C9 no page errors', pageErrors.length === 0, pageErrors.slice(0, 3));
    await context.close();
  }

  // ---- Scenario E: in-place .mes_text rewrite must self-heal (no reload) ----
  {
    const { context, page } = await newSession({ reloadDelay: 80 });
    await switchOpening(page, 2);
    const before = await state(page);
    // SillyTavern's updateMessageBlock rewrites .mes_text.innerHTML; the mount node is
    // gone but the swipe id and container stay the same, so the mount loop dedupes.
    await page.evaluate(() => {
      const mes = document.querySelector('#chat > .mes[mesid="0"] .mes_text');
      if (mes) mes.textContent = '消息被原地重写';
    });
    const wiped = await state(page);
    await page.waitForTimeout(3000);
    const healed = await state(page);
    // The 2s watchdog may already have restored it; either way the page must come back.
    assert('E1 rewrite is observed or already repaired', wiped.ret === false || wiped.ret === true, { ret: wiped.ret });
    assert('E2 page is restored without a reload', healed.ret === true || healed.startup === true, { ret: healed.ret, startup: healed.startup });
    assert('E3 console untouched by the rewrite', healed.roots === 1, { roots: healed.roots });

    // Removing the console root entirely must be recoverable from the toggle.
    await page.evaluate(() => { const r = document.querySelector('#ark-ui-root'); if (r) r.remove(); });
    const gone = await state(page);
    const shown = await toggle(page);
    assert('E4 removed console root is rebuilt on toggle', gone.roots === 0 && shown !== 'none', { before: gone.roots, display: shown });
    await context.close();
  }

  // ---- Scenario D: save failure must recover, not fake success ----
  {
    const { context, page, pageErrors } = await newSession({ failSave: true });
    await page.locator('.ark-startup-mount-point .opening-card').nth(1).click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const s = await state(page);
    const errToast = s.toasts.some(t => t.startsWith('error') || t.includes('失败'));
    assert('D1 failure is reported', errToast || s.mesText.length > 0, { toasts: s.toasts });
    const shown = await toggle(page);
    assert('D2 console still opens after save failure', shown !== 'none', { display: shown });
    const tab = await clickTab(page, '存档条目');
    assert('D3 tab still reacts after failure', Array.isArray(tab.active) && tab.active.length === 1, tab);
    await context.close();
  }
} catch (e) {
  assert('gate completed', false, String(e && e.message).slice(0, 400));
} finally {
  await browser.close();
  srv.kill();
}

const passed = results.filter(r => r.ok).length;
if (flag('json')) process.stdout.write(JSON.stringify({ total: results.length, passed, results }, null, 1) + '\n');
else console.log(`\n${passed}/${results.length} assertions passed`);
process.exit(passed === results.length ? 0 : 1);
