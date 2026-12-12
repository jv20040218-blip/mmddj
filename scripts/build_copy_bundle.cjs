'use strict';
const fs = require('node:fs'), path = require('node:path');
const dir = path.resolve(__dirname,'../extensions/arknights-copy-worldbook');
const filename = path.join(dir,'core.bundle.js');
const previous = fs.readFileSync(filename,'utf8').replace(/\r\n/g,'\n');
const cut = previous.indexOf('// ---- ');
if(cut < 0) throw Error('bundle header missing');
const modules = [...new Set(['core/character_names','core/book_snapshot','core/memory_recall',...Array.from(previous.matchAll(/^\/\/ ---- ((?:core|ui)\/[^\n]+) ----$/gm),x=>x[1])])];
let source = previous.slice(0,cut);
for(const id of modules){
  const body=fs.readFileSync(path.join(dir,id+'.js'),'utf8').replace(/\r\n/g,'\n');
  source += '// ---- '+id+' ----\n(function(){\nvar module={exports:{}};var exports=module.exports;\n'+body+'\n__cwb_modules['+JSON.stringify(id)+']=module.exports;\n__cwb_modules['+JSON.stringify(id.split('/').at(-1))+']=module.exports;\n})();\n';
}
fs.writeFileSync(filename,source+'})(typeof globalThis!=="undefined"?globalThis:this);\n');
