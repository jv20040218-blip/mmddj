'use strict';
const OLD='苇草',CURRENT='拉芙希妮';
const displayName=name=>name===OLD?CURRENT:name;
function actor(record){
 if(!record||record.canonical_name!==OLD)return record;
 return {...record,canonical_name:CURRENT,aliases:[...new Set([...(record.aliases||[]),OLD,CURRENT])]};
}
function migrateStore(store){
 let changed=false;
 for(const record of Object.values(store?.characters||{})){
  if(record.canonical_name!==OLD)continue;
  record.canonical_name=CURRENT;record.aliases=[...new Set([...(record.aliases||[]),OLD,CURRENT])];
  for(const form of Object.values(record.forms||{})){
   for(const field of ['comment_pk','label']){
    if(form[field]==='[独立角色]:'+OLD)form[field]='[独立角色]:'+CURRENT;
   }
   if(Array.isArray(form.keys)&&form.keys.includes(OLD)&&!form.keys.includes(CURRENT))form.keys.push(CURRENT);
  }
  changed=true;
 }
 if(store?.manual?.[OLD]){
  store.manual[CURRENT] ||= store.manual[OLD];delete store.manual[OLD];changed=true;
 }
 if(changed)store.rev=(store.rev||0)+1;
 return changed;
}
module.exports={OLD,CURRENT,displayName,actor,migrateStore};
