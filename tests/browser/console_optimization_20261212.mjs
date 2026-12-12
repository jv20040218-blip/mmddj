import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import compat from '../../tools/console_compat.cjs';
const root=fileURLToPath(new URL('../..',import.meta.url));
const { chromium }=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const server=spawn(process.execPath,['tests/browser/p0/server.cjs'],{cwd:root,stdio:['ignore','pipe','inherit']});
const port=JSON.parse(String((await once(server.stdout,'data'))[0])).port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  for(const width of [390,768,1280]){
    const page=await browser.newPage({viewport:{width,height:width===768?1024:800}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
    await page.goto('http://127.0.0.1:'+port+'/tests/browser/charpanel/index.html');
    await page.evaluate(()=>{
      window.__panel.unmount();
      const base=__fakeBook.actors[0];
      const actors=Array.from({length:765},(_,i)=>({...base,name:'成员'+i,aliases:['测试别名'+i],memory_enabled:i===520,memory_count:500}));
      actors[520].aliases=['童年别名','Talulah'];actors[520].memory_id='t';
      let stamp='first';
      window.metrics={reads:0,details:0,confirmations:0};
      const manager={listCharacters(){metrics.reads++;return {ok:true,characters:actors};},currentSave(){return {ok:true,key:'测试聊天',mode:'clone'};},
        memoryDetails(){metrics.details++;return {stamp};},
        replaceIndependentBase(name,formId,expected){metrics.confirmations++;if(expected!==stamp)throw Error('资料已变化');},
        invalidate(){stamp='second';}};
      window.manager=manager;
      window.__panel=__ARK_UI_CHARACTERBOOKPANEL__.mountCharacterBookPanel(document.getElementById('host'),{state:manager});
    });
    const search=page.getByRole('searchbox');await search.focus();
    const cardCount=await page.locator('.ark-cb-card').count();
    assert(cardCount>=2&&cardCount<=34);
    const searchMs=await page.evaluate(()=>{
      const input=document.querySelector('input[type=search]');
      input.dispatchEvent(new CompositionEvent('compositionstart'));input.value='tong';input.dispatchEvent(new InputEvent('input',{isComposing:true}));
      if(!document.querySelector('.ark-cb-card'))throw Error('IME input prematurely cleared results');
      input.value='童年别名';const start=performance.now();input.dispatchEvent(new CompositionEvent('compositionend'));
      return performance.now()-start;
    });
    assert.equal(await page.locator('.ark-cb-card').count(),1);
    assert(await search.evaluate(el=>el===document.activeElement));
    await search.fill('talulah');assert.equal(await page.locator('.ark-cb-card').getAttribute('data-actor'),'成员520');
    await search.fill('无此角色');assert(await page.locator('.ark-cb-empty').isVisible());
    await page.getByRole('button',{name:'清空筛选'}).click();
    await page.locator('[data-filter=memory]').click();assert.equal(await page.locator('.ark-cb-card').count(),1);
    await page.locator('[data-filter=all]').click();
    assert.deepEqual(await page.evaluate(()=>metrics),{reads:1,details:0,confirmations:0});
    await page.locator('.ark-cb-viewport').evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    const last=page.locator('.ark-cb-card[data-actor="成员764"]');
    await last.waitFor();
    const lastScroll=await page.locator('.ark-cb-viewport').evaluate(el=>el.scrollLeft);
    assert(lastScroll>40000);
    await last.click();await page.getByRole('button',{name:'‹ 返回角色列表'}).click();
    await page.waitForFunction(x=>document.querySelector('.ark-cb-viewport')?.scrollLeft>=x-3,lastScroll);
    await search.fill('童年别名');await page.locator('.ark-cb-card').click();
    await page.locator('.ark-cb-form').nth(1).click();assert.equal(await page.evaluate(()=>metrics.details),1);
    await page.evaluate(()=>manager.invalidate());
    await page.getByRole('button',{name:'更换基础档案并保留记忆'}).click();
    await page.locator('[role=dialog] [role=alert]').waitFor();
    assert.equal(await page.evaluate(()=>metrics.confirmations),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.evaluate(()=>{__panel.unmount();});
    await page.addStyleTag({content:compat.CONSOLE_LAYOUT_CSS});
    await page.addScriptTag({content:'window.consoleRenderer=('+compat.createConsoleRenderer.toString()+');'});
    await page.evaluate(async()=>{
      const v=await import('/vendor/54ed36d2a4bb4846.mjs');
      document.body.insertAdjacentHTML('afterbegin','<div id="chat"><div class="mes" mesid="499"><div class="mes_text">这是一段可见的楼层记录。</div></div></div>');
      const rows=Array.from({length:500},(_,i)=>({key:'row'+i,message_id:i,pinned:false,category:i===499?'承诺':'经历',source_hash:'exists',sections:{'经历':'记录 '+i}}));
      const mem={stamp:'s1',can_undo:false,affinity:20,content:'初始资料',rows,compression:{groups:[{text:'合并过的两条经历',sources:['row3','row4']}]}};
      window.__ARK_COPY_WORLDBOOK__={
        host:{identity:()=>({key:'current',chat:'current'}),prepare:async()=>({book:'当前副本'}),readRoster:()=>({characters:{test:{canonical_name:'测试角色',memory_enabled:true}}}),readBookIndex:()=>[{character_id:'test',enabled:true}]},
        manager:{memoryDetails:()=>structuredClone(mem),editMemory:async(id,change,stamp)=>{
          window.lastChange=change;
          if(change.kind==='undo'){mem.rows[499].pinned=false;mem.can_undo=false;}
          else{mem.affinity=Number(change.affinity);mem.can_undo=true;
            for(const row of change.rows)mem.rows[Number(row.key.slice(3))].sections['经历']=row.text;
            for(const pin of change.pins)mem.rows[Number(pin.key.slice(3))].pinned=pin.pinned;}
          return structuredClone(mem);
        }}
      };
      const ui={root:v.ref(null),visible:v.ref(true),theme:v.ref(null),tab:v.ref('archive'),close:()=>{},closePanel:()=>{}};
      const empty={render:()=>v.h('div','其他页面')};
      const app=v.createApp({setup(){return consoleRenderer(v,ui,{Lore:empty,Dashboard:empty,Tools:empty});}});
      app.config.errorHandler=e=>{(window.vueFailures??=[]).push(String(e));};
      app.mount(document.getElementById('host'));
    });
    await page.locator('.ark-save-page summary').click();await page.locator('.ark-memory-row').first().waitFor();
    const showRows=()=>page.locator('.ark-memory-row').count();
    assert.equal(await showRows(),24);
    await page.getByRole('button',{name:/加载更多记忆/}).click();assert.equal(await showRows(),48);
    await page.locator('[data-key=row0]').fill('隐藏后也须保存的草稿');
    const input=page.getByRole('searchbox',{name:'搜索记忆或来源楼层'});
    await input.fill('来源楼层 499');assert.equal(await showRows(),1);
    await page.getByRole('button',{name:'查看来源'}).click();assert.match(await page.locator('blockquote').innerText(),/可见的楼层记录/);
    await page.getByRole('button',{name:'置顶',exact:true}).click();
    await page.getByRole('button',{name:'保存全部'}).click();
    await page.waitForFunction(()=>!!window.lastChange);
    const change=await page.evaluate(()=>lastChange);
    assert.deepEqual(change.pins,[{key:'row499',pinned:true}]);assert.equal(change.rows[0].text,'隐藏后也须保存的草稿');
    assert.equal(change.rows.length,498);assert.deepEqual(change.merges,[{sources:['row3','row4'],text:'合并过的两条经历'}]);
    await input.fill('');await page.getByRole('combobox',{name:'筛选记忆'}).selectOption({label:'置顶'});
    assert.equal(await showRows(),1);
    await page.getByRole('button',{name:'撤销',exact:true}).click();await page.waitForFunction(()=>lastChange.kind==='undo');
    assert.equal(await showRows(),0);
    await page.getByRole('button',{name:'清空筛选'}).click();
    await input.fill('记录 4');await page.locator('textarea[data-sources]').waitFor();
    await page.getByRole('button',{name:'世界',exact:true}).click();
    assert.match(await page.locator('.ark-save-page').innerText(),/当前副本/);
    await page.getByRole('button',{name:'设置',exact:true}).click();await page.locator('select').selectOption('12');
    await page.getByRole('button',{name:'存档条目',exact:true}).click();await page.locator('.ark-save-page summary').click();await page.locator('.ark-memory-row').first().waitFor();
    assert.equal(await showRows(),12);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.ark-save-page').scrollWidth<=innerWidth));
    assert.deepEqual(await page.evaluate(()=>window.vueFailures||[]),[]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,actors:765,memories:500,initialCards:cardCount,searchMs,passed:true}));
    await page.close();
  }
} finally {await browser?.close();server.kill();}
