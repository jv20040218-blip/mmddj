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

test('long generated memory is saved verbatim, including negation',()=>{
 const p=F.createCopyWorldbookPlugin(F.createMemoryHost());p.enableCloneMode('A');
 p.createIndependentMemory('A',{character_id:'tal',canonical_name:'塔露拉'},{content:'原始资料',keys:['塔露拉']},[]);
 const memory='未答应解除约定，必须等对方确认。'+'完整事实'.repeat(30);
 const result=p.onVisibleGenerationComplete('A',{messageId:1,rawText:'<ark_turn>'+JSON.stringify({memory_updates:[{character_id:'tal',memory}]})+'</ark_turn>'});
 assert.equal(result.rejected,0);assert.equal(p.memoryDetails('A','tal').rows[0].sections['经历'],memory);
});
