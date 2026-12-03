'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const chunkSize = 1024 * 1024;

function buildTabletAssets(root) {
  const dataDir = path.join(root, 'data');
  const release = JSON.parse(fs.readFileSync(path.join(dataDir, 'data_manifest.json'), 'utf8'));
  const pack = release.packed;
  if (!/^data\/story_runtime\.[a-f0-9]{16}\.json\.gz$/.test(pack.path)) {
    throw new Error('Invalid packed story path');
  }
  const bytes = fs.readFileSync(path.join(root, pack.path));
  if (bytes.length !== pack.bytes || hash(bytes) !== pack.sha256) {
    throw new Error('Packed story does not match data_manifest.json');
  }
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const part = bytes.subarray(offset, offset + chunkSize);
    chunks.push({ offset, bytes: part.length, sha256: hash(part) });
  }
  const document = { schema: 1, data_version: release.data_version, pack, chunks };
  fs.writeFileSync(path.join(dataDir, 'tablet_assets.json'), JSON.stringify(document, null, 2) + '\n');
  return document;
}

if (require.main === module) {
  const manifest = buildTabletAssets(path.join(__dirname, '..'));
  console.log(JSON.stringify({ parts: manifest.chunks.length, bytes: manifest.pack.bytes }));
}

module.exports = { buildTabletAssets };
