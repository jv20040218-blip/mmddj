import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../clients/cloud-tavern/sync/ark-snapshot-hash.mjs';
test('native export expands references, compact reads stay compact, writes preserve revision conflicts', async()=>{
  const original=globalThis.fetch, oldLocation=globalThis.location;
  const content=JSON.stringify({reference:'base',overrides:{1:{uid:1,content:'原资料'}},removed:[]});
  const digest=sha256(content), calls=[];
  globalThis.location={href:'http://test.local/',origin:'http://test.local'};
  globalThis.fetch=async(input,init)=>{
    const b=JSON.parse(init.body);calls.push({input,b,init});
    if(String(input).endsWith('/edit')) return new Response('{}',{status:init.headers.get('X-World-Revision')==='r1'?200:409,headers:{'X-World-Revision':'r2'}});
    const entries=b.name.startsWith('ARK-BookSnapshot-')?{2147482999:{comment:'ARK::ChatLore::BookSnapshot::v1',disable:true,content}}:
      {2147482999:{comment:'ARK::ChatLore::BookSnapshot::v1',disable:true,content:JSON.stringify({snapshot_sha256:digest,switches:{1:false}})}};
    return new Response(JSON.stringify({entries}),{headers:{'X-World-Revision':'r1'}});
  };
  try {
    await import('../clients/cloud-tavern/sync/world-revisions.mjs?test='+Date.now());
    const body=JSON.stringify({name:'ARK-ChatLore-A'}), headers={'X-CSRF-Token':'fixture'};
    const full=await (await fetch('/api/worldinfo/get',{body,headers})).json();
    const pin=JSON.parse(full.entries[2147482999].content);
    assert.equal(pin.overrides[1].content,'原资料');assert.equal(pin.switches[1],false);
    const count=calls.length;
    const compact=await (await fetch('/api/worldinfo/get',{body,headers,arkWorldName:'ARK-ChatLore-A',arkCompactSnapshot:true})).json();
    assert.equal(calls.length,count+1);assert.equal(JSON.parse(compact.entries[2147482999].content).snapshot_sha256,digest);
    assert.equal((await fetch('/api/worldinfo/edit',{body,headers})).status,200);
    assert.equal((await fetch('/api/worldinfo/edit',{body,headers:{'X-World-Revision':'stale'}})).status,409);
  } finally {globalThis.fetch=original;globalThis.location=oldLocation;}
});
