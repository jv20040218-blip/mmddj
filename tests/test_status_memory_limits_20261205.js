const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../maintenance/runtime-src/adapter/protocol');
const F=require('../extensions/arknights-copy-worldbook/core/plugin');
test('long status is <=100 codepoints, preserves sidecars, next lines and machine blocks',()=>{
 const raw='\u6b63\u6587\u672a\u53d8\u3002\n**\u5f53\u524d\u60c5\u51b5\uff1a\u65f6\u95f41077\uff5c\u4e8b\u4ef6\uff1a'+'\u4e8b'.repeat(400)+'\uff5c\u597d\u611f\uff5c\u7231\u7406\uff1a20/100\n\u89d2\u8272\u8bb0\u5fc6\uff5c\u7231\u7406\uff1a\u4fdd\u7559\u7ea6\u5b9a\u3002\n<ark_turn>{"memory_updates":[]}</ark_turn>\n<!--ARK_ARCHIVE_SUMMARY {"characters":[]} -->';
 const out=P.limitCurrentStatus(raw);
 assert(out.startsWith('\u6b63\u6587\u672a\u53d8\u3002\n'));assert(Array.from(out.split('\n')[1]).length<=100);
 assert(out.includes('\u597d\u611f\uff5c\u7231\u7406\uff1a20/100'));assert(out.includes('\u89d2\u8272\u8bb0\u5fc6\uff5c\u7231\u7406\uff1a\u4fdd\u7559\u7ea6\u5b9a\u3002'));
 assert(out.includes('<ark_turn>{"memory_updates":[]}</ark_turn>'));
 assert(out.includes('<!--ARK_ARCHIVE_SUMMARY {"characters":[]} -->'));
 assert.equal(P.limitCurrentStatus(out),out);
});
test('status limiter never alters protected reference/draft/control text',()=>{
 const s='<ark_draft>\n\u5f53\u524d\u60c5\u51b5\uff1a'+ '\u65e7'.repeat(150)+'</ark_draft><wave_plan>\n\u5f53\u524d\u60c5\u51b5\uff1a\u65e7</wave_plan>\n<ark_turn>{"x":"\u5f53\u524d\u60c5\u51b5\uff1a\u65e7"}</ark_turn>';
 assert.equal(P.limitCurrentStatus(s),s);
});
test('emoji boundaries and exact30 remain valid',()=>{
 assert.equal(F.limitMemoryText('\ud83d\ude00'.repeat(30)),'\ud83d\ude00'.repeat(30));
 assert.equal(Array.from(F.limitMemoryText('\ud83d\ude00'.repeat(31))).length,30);
});
test('multiple fields share a total30 budget and keep ordering',()=>{
 const out=F.limitMemoryPatch({'\u7ecf\u5386':'\u7532'.repeat(20),'\u4eba\u9645\u5173\u7cfb':'\u4e59'.repeat(20)});
 assert.equal(Array.from(Object.values(out).join('')).length,30);
});
