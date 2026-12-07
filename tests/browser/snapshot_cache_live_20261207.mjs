// Read-only native browser IO against an existing pinned chat worldbook.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const pack=path.dirname(repo);
const {chromium}=await import(new URL('../../../08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs',import.meta.url));
const cred=JSON.parse((await fs.readFile(path.join(pack,'06_私密交接包/01_当前连接凭据/连接凭据.json'),'utf8')).replace(/^\uFEFF/,''));
const st=cred.server.sillytavern, base=st.url.replace(/\/$/,'');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
  const context=await browser.newContext({httpCredentials:{username:st.user,password:st.password}});
  const page=await context.newPage();
  // A blank same-origin page avoids loading the full app or saving its settings.
  await page.route(base+'/ark-readonly-snapshot-check',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Read-only snapshot check</title>'}));
  await page.goto(base+'/ark-readonly-snapshot-check');
  const response=await context.request.get(base+'/scripts/ark-world-revisions.mjs');
  assert.equal(response.status(),200);
  const sha256=createHash('sha256').update(await response.body()).digest('hex');
  const local=createHash('sha256').update(await fs.readFile(path.join(repo,'clients/cloud-tavern/sync/world-revisions.mjs'))).digest('hex');
  assert.equal(sha256,local);
  const result=await page.evaluate(async({name})=>{
    const csrf=await (await fetch('/csrf-token')).json();
    const headers={'Content-Type':'application/json','X-CSRF-Token':csrf.token};
    const native=fetch.bind(window); let snapshotRequests=0;
    window.fetch=(input,init)=>{
      if(typeof init?.body==='string' && JSON.parse(init.body).name?.startsWith('ARK-BookSnapshot-')) snapshotRequests++;
      return native(input,init);
    };
    await import('/scripts/ark-world-revisions.mjs?cache-check=20261207');
    const read=async compact=>{
      const r=await fetch('/api/worldinfo/get',{method:'POST',headers,body:JSON.stringify({name}),arkCompactSnapshot:compact});
      if(!r.ok) throw Error('World read failed: '+r.status);
      return JSON.parse((await r.json()).entries[2147482999].content);
    };
    const compact=await read(true);
    const [a,b]=await Promise.all([read(false),read(false)]);
    const c=await read(false);
    return {snapshotRequests,originalEntries:Object.keys(a.overrides||{}).length,
      expanded:!a.snapshot_sha256,repeatEqual:JSON.stringify(a)===JSON.stringify(b)&&JSON.stringify(a)===JSON.stringify(c),
      switchesPreserved:JSON.stringify(a.switches)===JSON.stringify(compact.switches||{}),
      compactReference:typeof compact.snapshot_sha256==='string',playerDataWrites:0};
  },{name:process.env.ARK_TEST_BOOK});
  assert.equal(result.snapshotRequests,1);
  assert.equal(result.expanded,true); assert.equal(result.repeatEqual,true);
  assert.equal(result.switchesPreserved,true); assert.equal(result.compactReference,true);
  assert.ok(result.originalEntries>0);
  const receipt={...result,sha256,httpStatus:200,fullAppUI:false,realTablet:false,modelCalls:0};
  await fs.writeFile(path.join(pack,'08_运维与验收/当前版本核验/snapshot_cache_browser_20261207.json'),JSON.stringify(receipt,null,2));
  console.log(JSON.stringify(receipt));
} finally {await browser.close();}
