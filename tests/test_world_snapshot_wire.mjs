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
    const snapshotCalls=()=>calls.filter(c=>c.b.name.startsWith('ARK-BookSnapshot-')).length;
    const opened=await Promise.all([0,1].map(()=>fetch('/api/worldinfo/get',{body,headers}).then(r=>r.json())));
    assert.equal(snapshotCalls(),1);
    for (const full of opened) {
      const pin=JSON.parse(full.entries[2147482999].content);
      assert.equal(pin.overrides[1].content,'原资料');
      assert.equal(pin.switches[1],false);
    }
    const repeated=await (await fetch('/api/worldinfo/get',{body,headers})).json();
    assert.equal(JSON.parse(repeated.entries[2147482999].content).overrides[1].content,'原资料');
    assert.equal(snapshotCalls(),1);
    const direct=await fetch('/api/worldinfo/get',{body:JSON.stringify({name:'ARK-BookSnapshot-'+digest}),headers});
    assert.equal(direct.status,200);
    assert.equal((await direct.json()).entries[2147482999].comment,'ARK::ChatLore::BookSnapshot::v1');
    assert.equal(snapshotCalls(),1);
    const count=calls.length;
    const compact=await (await fetch('/api/worldinfo/get',{body,headers,arkWorldName:'ARK-ChatLore-A',arkCompactSnapshot:true})).json();
    assert.equal(calls.length,count+1);assert.equal(JSON.parse(compact.entries[2147482999].content).snapshot_sha256,digest);
    assert.equal((await fetch('/api/worldinfo/edit',{body,headers})).status,200);
    assert.equal((await fetch('/api/worldinfo/edit',{body,headers:{'X-World-Revision':'stale'}})).status,409);
  } finally {globalThis.fetch=original;globalThis.location=oldLocation;}
});

test('snapshot network failure can retry; chat switches and changed digests stay independent', async()=>{
  const original=globalThis.fetch, oldLocation=globalThis.location;
  const content=JSON.stringify({overrides:{1:{content:'original'}}});
  const newer=JSON.stringify({overrides:{1:{content:'updated'}}});
  const digest=sha256(content), nextDigest=sha256(newer);
  let fail=true, active=digest, downloads=0;
  globalThis.location={href:'http://test.local/',origin:'http://test.local'};
  globalThis.fetch=async(input,init)=>{
    const {name}=JSON.parse(init.body);
    if(name.startsWith('ARK-BookSnapshot-')) {
      downloads++;
      if(fail) { fail=false; throw Error('network unavailable'); }
      return Response.json({entries:{2147482999:{comment:'ARK::ChatLore::BookSnapshot::v1',disable:true,content:name.endsWith(nextDigest)?newer:content}}});
    }
    return Response.json({entries:{2147482999:{comment:'ARK::ChatLore::BookSnapshot::v1',disable:true,content:JSON.stringify({snapshot_sha256:active,switches:{1:name.endsWith('B')}})}}});
  };
  try {
    await import('../clients/cloud-tavern/sync/world-revisions.mjs?retry='+Date.now());
    const read=async name=>JSON.parse((await (await fetch('/api/worldinfo/get',{body:JSON.stringify({name})})).json()).entries[2147482999].content);
    await assert.rejects(read('ARK-ChatLore-A'),/network unavailable/);
    assert.equal((await read('ARK-ChatLore-A')).switches[1],false);
    assert.equal((await read('ARK-ChatLore-B')).switches[1],true);
    assert.equal(downloads,2);
    active=nextDigest;
    assert.equal((await read('ARK-ChatLore-A')).overrides[1].content,'updated');
    assert.equal(downloads,3);
  } finally {globalThis.fetch=original;globalThis.location=oldLocation;}
});
