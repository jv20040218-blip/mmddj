'use strict';
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'../extensions/arknights-copy-worldbook');
const file=path.join(base,'core.bundle.js'),old=fs.readFileSync(file,'utf8');
const ids=[...new Set(['core/hash','core/snapshot_store',...Array.from(old.matchAll(/^\/\/ ---- ((?:core|ui)\/[^\r\n]+) ----$/gm),m=>m[1])])];
let out=old.slice(0,old.indexOf('// ---- '));
for(const id of ids){
  const body=fs.readFileSync(path.join(base,id+'.js'),'utf8').replaceAll('\r\n','\n');
  out+='// ---- '+id+' ----\n(function(){\nvar module={exports:{}};var exports=module.exports;\n'+body+
    '\n__cwb_modules['+JSON.stringify(id)+']=module.exports;\n__cwb_modules['+JSON.stringify(id.split('/').at(-1))+']=module.exports;\n})();\n';
}
out+='})(typeof globalThis!=="undefined"?globalThis:this);\n';
fs.writeFileSync(file,out);
const hash=fs.readFileSync(path.join(base,'core/hash.js'),'utf8').replaceAll('\r\n','\n');
fs.writeFileSync(path.join(base,'hash.worker.js'),hash+'\nself.onmessage = e => self.postMessage(sha256(e.data));\n');
fs.writeFileSync(path.resolve(__dirname,'../clients/cloud-tavern/sync/ark-snapshot-hash.mjs'),hash+'\nexport {sha256};\n');
console.log('Memory bundle and snapshot hash helpers rebuilt.');
