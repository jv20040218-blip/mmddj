'use strict';
const {sha256} = require('./hash');
const UID = 2147482999;
const COMMENT = 'ARK::ChatLore::BookSnapshot::v1';
const PREFIX = 'ARK-BookSnapshot-';
async function decode(book, digest, hash = sha256) {
  const row = book?.entries?.[UID];
  if (!row || row.comment !== COMMENT || row.disable !== true || await hash(row.content) !== digest)
    throw Error('主书快照缺失或校验失败，请保留原存档后恢复快照');
  return JSON.parse(row.content);
}
function createStore(io) {
  const saved = new Map(), loaded = new Map();
  return {
    async load(pin) {
      if (!pin?.snapshot_sha256) return pin;
      const digest = pin.snapshot_sha256;
      if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('主书快照编号异常');
      if (!loaded.has(digest)) loaded.set(digest, await decode(await io.read(PREFIX + digest), digest, io.digest));
      const restored = {...loaded.get(digest), switches:pin.switches || {}};
      saved.set(restored, digest);
      return restored;
    },
    async save(pin) {
      // Switches belong to the chat. The immutable prose can be shared.
      const {switches, ...base} = pin;
      if (!saved.has(pin)) {
        const content = JSON.stringify(base), digest = await (io.digest || sha256)(content), name = PREFIX + digest;
        const existing = await io.read(name);
        if (existing?.entries?.[UID]) await decode(existing, digest, io.digest);
        else {
          const book = {entries:{[UID]:{uid:UID,comment:COMMENT,key:[],keysecondary:[],disable:true,constant:false,content}},ark_snapshot_sha256:digest};
          await io.write(name, book);
          await decode(await io.read(name), digest, io.digest);
        }
        saved.set(pin, digest);
      }
      return {snapshot_sha256:saved.get(pin), switches:switches || {}};
    }
  };
}
module.exports = {createStore,decode,UID,COMMENT,PREFIX};
