'use strict';

// The immutable release book is shared by all saves. Each save keeps only its differences.
const reference = '45e1537a810f956694f6db1a9df6f128fdbf0d1e6076bc0c79a2c97b699684f0';
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}
function snapshot(base, live) {
  if (!live?.entries || Array.isArray(live.entries) || !Object.keys(live.entries).length)
    throw Error('主世界书未读到有效条目，请确认酒馆已保存后重试');
  const overrides = {}, removed = [];
  for (const [uid, row] of Object.entries(live.entries)) {
    if (!row || !Number.isSafeInteger(row.uid) || String(row.uid) !== uid) throw Error('主世界书条目编号异常');
    if (!base[uid] || JSON.stringify(stable(base[uid])) !== JSON.stringify(stable(row))) overrides[uid] = row;
  }
  for (const uid of Object.keys(base)) if (!Object.hasOwn(live.entries, uid)) removed.push(uid);
  return {reference, overrides, removed};
}
function restore(base, pin) {
  if (!pin) return base;
  if (pin.reference !== reference || !pin.overrides || !Array.isArray(pin.removed)) throw Error('无法识别本档主书快照');
  const rows = {...base, ...pin.overrides};
  for (const uid of pin.removed) delete rows[uid];
  return rows;
}
function project(lores, name, rows, ownedNames, ownedUids) {
  const lists = ['characterLore','globalLore','personaLore','chatLore'].map(k => lores?.[k]).filter(Array.isArray);
  const target = lists.find(list => list.some(e => e.world === name)) || lores?.characterLore;
  if (!Array.isArray(target)) return;
  for (const list of lists) {
    let write = 0;
    for (const row of list) if (row.world !== name) list[write++] = row;
    list.length = write;
  }
  for (const row of Object.values(rows)) {
    const nameMatch = /^\[角色\]\s*[:：]\s*([^（(]+?)(?:\s*[（(]|$)/.exec(row.comment || '');
    if (ownedUids.has(String(row.uid)) || (nameMatch && ownedNames.has(nameMatch[1].trim()))) continue;
    target.push({...row,world:name});
  }
}
module.exports = {reference,snapshot,restore,project};
