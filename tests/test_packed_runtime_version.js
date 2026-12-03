const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {loadRuntime} = require('../maintenance/runtime-src/ui/loader.js');
const root = path.resolve(__dirname, '..');
test('the published pack version agrees with every loader entry and loads without JSON fallback', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data/data_manifest.json')));
  const bytes = fs.readFileSync(path.join(root, manifest.packed.path));
  const version = JSON.parse(zlib.gunzipSync(bytes)).data_version;
  const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  const runtime = fs.readFileSync(path.join(root, 'runtime-v1.9.7.mjs'), 'utf8');
  const pin = index.match(/packed:\s*\{[^}]*?version:\s*(['"])([^'"]+)\1/);
  assert(pin);
  assert.equal(pin[2], version);
  assert.equal(manifest.data_version, version);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'data/tablet_assets.json'))).data_version, version);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'release.json'))).data_version, version);
  assert(runtime.includes('__ext.packed.version===' + JSON.stringify(version)));
  const seen = [];
  const result = await loadRuntime({config: {packed: {url: 'http://fixture/pack', version}}, fetchImpl: async url => {
    seen.push(url);
    return url === 'http://fixture/pack' ? new Response(bytes) : new Response('', {status: 404});
  }});
  assert.equal(result.url, 'http://fixture/pack');
  assert.equal(seen.length, 1);
  assert(result.data.corpus.nodes.length > 0);
});
