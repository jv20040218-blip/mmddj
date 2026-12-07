"""Targeted install: preserve all user data and patch only ARK_UI plus its rule entry."""
from pathlib import Path
import base64,copy,hashlib,json,os,struct,sys,time,zipfile,zlib
def sha(b):return hashlib.sha256(b).hexdigest()
def patch_card(blob,runtime,rules):
 assert blob[:8]==b'\x89PNG\r\n\x1a\n'
 parts=[blob[:8]];pos=8;count=0
 for_expected={'66d280682a65bc1a21a1ded46e79de8601936f5411a5c6f7d4246a83c8b47474','80d4fcce0ba78d588959b070f52785056eb0135e04bfac0744920b339f40690a','8a51d8bf9985331d8add9a90530516fcbd47c1d94886251b3f2aa5cbf508900b','e2982dbfa1dba25d1f89c9b469c1cc00cf35309b48448a5ee590dec1913ff9bd',sha(runtime.encode())}
 while pos<len(blob):
  n=struct.unpack('>I',blob[pos:pos+4])[0];kind=blob[pos+4:pos+8];data=blob[pos+8:pos+8+n];end=pos+n+12
  assert end<=len(blob)
  if kind==b'tEXt' and data.split(b'\0',1)[0] in (b'chara',b'ccv3'):
   keyword,encoded=data.split(b'\0',1);card=json.loads(base64.b64decode(encoded));before=copy.deepcopy(card)
   scripts=card['data']['extensions']['tavern_helper']['scripts'];selected=[s for s in scripts if str(s.get('name','')).startswith('ARK_UI')]
   assert len(selected)==1
   old=selected[0]['content'];assert sha(old.encode()) in for_expected,'Installed runtime has unreviewed changes'
   selected[0]['content']=runtime
   entries=card['data']['character_book']['entries'];rules_entries=[e for e in entries if (e.get('comment') or e.get('name'))=='ARK\u5267\u60c5\u8fd0\u884c\u89c4\u5219']
   assert len(rules_entries)==1,'Rule layout changed'
   old_rules=rules_entries[0]['content'];rules_entries[0]['content']=rules
   old_regex=copy.deepcopy(card['data']['extensions'].get('regex_scripts'))
   rule={'id':'ark-reed-name-footer-display-v1','scriptName':'拉芙希妮｜旧名状态标题兼容','findRegex':r'/(好感|角色记忆)(\s*[｜|]\s*)苇草(?=\s*[：:])/g','replaceString':'$1$2拉芙希妮','trimStrings':[],'placement':[2],'disabled':False,'markdownOnly':True,'promptOnly':False,'runOnEdit':True,'substituteRegex':0,'minDepth':None,'maxDepth':None}
   card['data']['extensions']['regex_scripts']=[r for r in old_regex or [] if r.get('id')!=rule['id']]+[rule]
   check=copy.deepcopy(card)
   next(s for s in check['data']['extensions']['tavern_helper']['scripts'] if str(s.get('name','')).startswith('ARK_UI'))['content']=old
   next(e for e in check['data']['character_book']['entries'] if (e.get('comment') or e.get('name'))=='ARK\u5267\u60c5\u8fd0\u884c\u89c4\u5219')['content']=old_rules
   if old_regex is None:check['data']['extensions'].pop('regex_scripts',None)
   else:check['data']['extensions']['regex_scripts']=old_regex
   assert check==before
   data=keyword+b'\0'+base64.b64encode(json.dumps(card,ensure_ascii=False,separators=(',',':')).encode())
   parts.append(struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff));count+=1
  else:parts.append(blob[pos:end])
  pos=end
 assert count and pos==len(blob)
 return b''.join(parts)

def install(st,payload):
 st=Path(st).resolve();u=st/'data/default-user';ext=u/'extensions/mmddj';cwb=u/'extensions/arknights-copy-worldbook';card=u/'characters/ark-story-v1.9.7.png'
 assert ext.is_dir() and cwb.is_dir() and card.is_file() and (u/'settings.json').is_file()
 with zipfile.ZipFile(payload) as z:files={n:z.read(n) for n in z.namelist()}
 expected=json.loads(files['install_hashes.json'])
 assert all(sha(files[n])==v for n,v in expected.items())
 rel=json.loads(files['release.json']);runtime=files['runtime-v1.9.7.mjs'].decode()
 assert sha(runtime.encode())==rel['card_script_sha256']
 pending={ext/'runtime-v1.9.7.mjs':files['runtime-v1.9.7.mjs'],ext/'release.json':files['release.json']}
 for name in ['index.js','core.bundle.js','manifest.json']:
  body=files['extensions/arknights-copy-worldbook/'+name]
  pending[cwb/name]=body
  pending[ext/'extensions/arknights-copy-worldbook'/name]=body
 pending[card]=patch_card(card.read_bytes(),runtime,json.loads(files['rules.json']))
 protected=[]
 for folder in ['chats','group chats','worlds','characters']:
  if (u/folder).exists():protected.extend(p for p in (u/folder).rglob('*') if p.is_file() and p!=card)
 protected.append(u/'settings.json')
 before={str(p):sha(p.read_bytes()) for p in protected}
 old={p:p.read_bytes() if p.exists() else None for p in pending}
 backup=st.parent/'.ark-story-deploy-backup'/('status-memory-ui-20261205-'+str(time.time_ns()))
 backup.mkdir(parents=True)
 for i,(p,b) in enumerate(old.items()):
  if b is not None:(backup/(str(i)+'-'+p.name)).write_bytes(b)
 (backup/'paths.json').write_text(json.dumps([str(p) for p in pending]),encoding='utf-8')
 try:
  for p,b in pending.items():
   p.parent.mkdir(parents=True,exist_ok=True);temp=p.with_name(p.name+'.ark-install-tmp');temp.write_bytes(b);os.replace(temp,p)
  assert all(p.read_bytes()==b for p,b in pending.items())
  # These paths are never write destinations. Keep concurrent player saves rather than
  # requiring an idle browser or rolling back a successful code install because of them.
  assert not set(protected).intersection(pending)
  changed_protected=[str(p) for p in protected if not p.exists() or before[str(p)]!=sha(p.read_bytes())]
  result={'ok':True,'build':rel['build_id'],'extension':json.loads(files['extensions/arknights-copy-worldbook/manifest.json'])['version'],'runtime_sha256':sha(runtime.encode()),'installed_card_sha256':sha(card.read_bytes()),'changed_files':len(pending),'protected_files':len(protected),'protected_unchanged':not changed_protected,'concurrent_player_file_changes':len(changed_protected),'backup':str(backup),'service_restarted':False}
  (backup/'receipt.json').write_text(json.dumps(result,indent=2))
  print(json.dumps(result));return result
 except BaseException:
  for p,b in old.items():
   if b is None:p.unlink(missing_ok=True)
   else:p.write_bytes(b)
  raise
if __name__=='__main__':install(sys.argv[1],sys.argv[2])

