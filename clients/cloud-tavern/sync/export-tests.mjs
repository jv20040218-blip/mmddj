import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportLocalSnapshot} from './export-local.mjs';
test('native export preserves UTF-8 across chunk boundaries and confirms complete length', async () => {
    const snapshot = {rows: [{mes: '塔露拉🌸'.repeat(20000), extra: {untouched: true}}]};
    const chunks = [];
    let expected, finished = false;
    const bridge = {
        beginExport(token, length) { assert.equal(token, 'token'); expected = length; return true; },
        appendExport(token, data) { chunks.push(Buffer.from(data, 'base64')); return true; },
        finishExport() { finished = true; return Buffer.concat(chunks).length === expected; }
    };
    await exportLocalSnapshot(snapshot, bridge, 'token');
    assert(finished);
    assert(chunks.length > 1);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString('utf8')), snapshot);
});
test('native export errors never report a completed file', async () => {
    let finishCalled = false;
    await assert.rejects(() => exportLocalSnapshot({mes: '原始资料'}, {
        beginExport: () => true, appendExport: () => false, finishExport() {finishCalled = true;}
    }, 'token'), /导出写入失败/);
    assert.equal(finishCalled, false);
});
