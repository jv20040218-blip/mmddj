'use strict';
// Rebuild only the current loader/card, preserving the installed UI and memory work.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const codec = require('./png_card.cjs');
const {patchDuplicateMounts} = require('../tools/console_mount_events.cjs');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const pending = new Map();
const write = (name, value) => pending.set(name, value);
const manifest = JSON.parse(read('data/data_manifest.json'));
const packed = fs.readFileSync(path.join(root, manifest.packed.path));
assert.equal(digest(packed), manifest.packed.sha256);
const actual = JSON.parse(zlib.gunzipSync(packed));
const version = actual.data_version;
assert.equal(typeof version, 'string');
const loader = read('maintenance/runtime-src/ui/loader.js').replace(/\r\n/g, '\n').trimEnd();
let runtime = read('runtime-v1.9.7.mjs');
const modulePattern = /__def\("ui\/loader",function\(module,exports,require\)\{\n[\s\S]*?\n\}\);/g;
assert.equal([...runtime.matchAll(modulePattern)].length, 1);
runtime = runtime.replace(modulePattern, () => '__def("ui/loader",function(module,exports,require){\n' + loader + '\n});');
for (const id of ['adapter/index']) {
  const marker='__def("'+id+'",function(module,exports,require){\n';
  const at=runtime.indexOf(marker), end=runtime.indexOf('\n});\n__def(',at);
  assert(at>=0 && end>at && runtime.indexOf(marker,at+1)<0);
  runtime=runtime.slice(0,at)+marker+read('maintenance/runtime-src/'+id+'.js').replace(/\r\n/g,'\n').trimEnd()+runtime.slice(end);
}
const consoleSource=read('tools/console_compat.cjs').replace(/\r\n/g,'\n');
for(const name of ['createConsoleRenderer','createScenarioSwitch']){
  const marker='function '+name+'(';
  const at=runtime.indexOf(marker), start=consoleSource.indexOf(marker);
  assert(at>=0 && start>=0 && runtime.indexOf(marker,at+1)<0);
  const end=runtime.indexOf('\n}',at)+2, sourceEnd=consoleSource.indexOf('\n}',start)+2;
  assert(end>at && sourceEnd>start);
  runtime=runtime.slice(0,at)+consoleSource.slice(start,sourceEnd)+runtime.slice(end);
}
runtime = patchDuplicateMounts(runtime);
runtime = runtime.replace(/__ext\.packed\.version===["'][a-f0-9]+["']/, '__ext.packed.version===' + JSON.stringify(version));
runtime = runtime.replace(/globalThis\.__ARK_STORY_BUILD__="[a-f0-9]+";/, 'globalThis.__ARK_STORY_BUILD__="000000000000";');
const build = digest(runtime).slice(0, 12);
runtime = runtime.replace('__ARK_STORY_BUILD__="000000000000"', '__ARK_STORY_BUILD__=' + JSON.stringify(build));
write('runtime-v1.9.7.mjs', runtime);
let index = read('index.js');
const pin = /(packed:\s*\{\s*url:\s*new URL\()(['"])([^'"]+)\2/;
const pinVersion = /(packed:\s*\{[^}]*?version:\s*)(['"])([^'"]+)\2/;
assert(pin.test(index) && pinVersion.test(index));
index = index.replace(pin, (whole, prefix, quote, previous) => previous === manifest.packed.path ? whole : prefix + JSON.stringify(manifest.packed.path));
index = index.replace(pinVersion, (whole, prefix, quote, previous) => previous === version ? whole : prefix + JSON.stringify(version));
write('index.js', index);
manifest.data_version = version;
write('data/data_manifest.json', JSON.stringify(manifest, null, 2) + '\n');
const ranges = JSON.parse(read('data/tablet_assets.json'));
ranges.data_version = version;
write('data/tablet_assets.json', JSON.stringify(ranges, null, 2) + '\n');
const original = codec.readCard(path.join(root, 'cards/ark-story-v1.9.7.png'));
const card = structuredClone(original.card);
const scripts = card.data.extensions.tavern_helper.scripts.filter(script => script.name.startsWith('ARK_UI'));
assert.equal(scripts.length, 1);
scripts[0].content = runtime;
const png = Buffer.concat([original.buffer.subarray(0, 8), ...codec.chunks(original.buffer).map(chunk => chunk.start === original.chunk.start ? codec.buildChunk(card) : chunk.raw)]);
write('cards/ark-story-v1.9.7.png', png);
const release = JSON.parse(read('release.json'));
Object.assign(release, {build_id: build, card_script_sha256: digest(runtime), data_version: version});
Object.assign(release.card, {script_sha256: digest(runtime), sha256: digest(png), bytes: png.length});
write('release.json', JSON.stringify(release, null, 2) + '\n');
const originals = new Map([...pending.keys()].map(name => [name, fs.readFileSync(path.join(root, name))]));
const applied = [];
try {
  for (const [name, value] of pending) { fs.writeFileSync(path.join(root, name), value); applied.push(name); }
} catch (error) {
  for (const name of applied.reverse()) fs.writeFileSync(path.join(root, name), originals.get(name));
  throw error;
}
console.log(JSON.stringify({data_version: version, build_id: build, runtime_sha256: digest(runtime), card_sha256: digest(png)}));
