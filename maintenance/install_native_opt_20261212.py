"""Guarded code/card-only install. Existing character data is read and patched in place."""
from pathlib import Path
import base64,copy,hashlib,json,os,struct,sys,time,zipfile,zlib

def sha(data):return hashlib.sha256(data).hexdigest()

def patch_card(original,runtime,previous_runtime_sha):
    assert original[:8]==b'\x89PNG\r\n\x1a\n'
    result=[original[:8]];pos=8;count=0
    while pos<len(original):
        size=int.from_bytes(original[pos:pos+4],'big');end=pos+size+12
        assert end<=len(original)
        kind=original[pos+4:pos+8];body=original[pos+8:end-4]
        assert zlib.crc32(kind+body)==int.from_bytes(original[end-4:end],'big')
        if kind==b'tEXt' and body.split(b'\0',1)[0] in (b'chara',b'ccv3'):
            keyword,encoded=body.split(b'\0',1);card=json.loads(base64.b64decode(encoded));before=copy.deepcopy(card)
            scripts=card['data']['extensions']['tavern_helper']['scripts']
            selected=[s for s in scripts if s.get('name','').startswith('ARK_UI')];assert len(selected)==1
            old=selected[0]['content'];assert sha(old.encode()) in {previous_runtime_sha,sha(runtime.encode())}
            selected[0]['content']=runtime
            check=copy.deepcopy(card)
            next(s for s in check['data']['extensions']['tavern_helper']['scripts'] if s.get('name','').startswith('ARK_UI'))['content']=old
            assert check==before,'Character data changed outside ARK_UI'
            body=keyword+b'\0'+base64.b64encode(json.dumps(card,ensure_ascii=False,separators=(',',':')).encode())
            result.append(struct.pack('>I',len(body))+kind+body+struct.pack('>I',zlib.crc32(kind+body)&0xffffffff));count+=1
        else:result.append(original[pos:end])
        pos=end
    assert count and pos==len(original)
    return b''.join(result)

def install(root,payload):
    root=Path(root).resolve();user=root/'data/default-user';ext=user/'extensions/mmddj'
    names={'data/data_manifest.json','index.js','runtime-v1.9.7.mjs','release.json','cards/ark-story-v1.9.7.png'}
    names.update('extensions/arknights-copy-worldbook/'+n for n in ['index.js','core.bundle.js','manifest.json'])
    names.update('extensions/ark-independent-stage/'+n for n in ['index.js','portraits.mjs','manifest.json','frame.mjs','player.js','stage.html'])
    allowed={'extensions/mmddj/'+n for n in names}
    allowed.update('extensions/arknights-copy-worldbook/'+n for n in ['index.js','core.bundle.js','manifest.json'])
    with zipfile.ZipFile(payload) as z:
        manifest=json.loads(z.read('install.json'));assert set(manifest['files'])==allowed
        runtime=z.read('runtime-v1.9.7.mjs').decode();pending=[]
        for relative,item in manifest['files'].items():
            target=user/relative;old=target.read_bytes()
            if relative=='extensions/mmddj/cards/ark-story-v1.9.7.png':
                data=patch_card(old,runtime,manifest['previous_runtime_sha'])
            else:
                data=z.read(item['source'])
            assert sha(data)==item['new'] and sha(old) in {item['old'],item['new']},'Deployed code changed: '+relative
            pending.append((target,old,data))
        card_path=user/'characters/ark-story-v1.9.7.png';original=card_path.read_bytes()
        assert sha(original)==manifest['private_old'],'Live card changed since preflight'
        private_new=patch_card(original,runtime,manifest['previous_runtime_sha'])
        assert sha(private_new)==manifest['private_new'],'Private card mismatch'
        pending.append((card_path,original,private_new))
    backup=root.parent/'.ark-story-deploy-backup'/('native-opt-20261212-'+str(time.time_ns()));backup.mkdir(parents=True)
    for p,old,_ in pending:
        dest=backup/p.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(old)
    applied=[]
    try:
        for p,old,data in pending:
            assert p.read_bytes()==old,'Concurrent code/card edit: '+p.name
            st=p.stat();temp=p.with_name(p.name+'.native-opt.tmp');temp.write_bytes(data)
            os.chmod(temp,st.st_mode);os.chown(temp,st.st_uid,st.st_gid);os.replace(temp,p);applied.append((p,old,data))
        assert all(p.read_bytes()==data for p,_,data in pending)
    except BaseException:
        for p,old,data in reversed(applied):
            if p.read_bytes()==data:p.write_bytes(old)
        raise
    report={'backup':str(backup),'files':{str(p.relative_to(root)):sha(data) for p,_,data in pending},
        'player_card_sha256':sha(pending[-1][2]),'chat_writes':0,'worldbook_writes':0,'settings_writes':0,'preset_writes':0,'model_calls':0,'restart':False}
    (backup/'receipt.json').write_text(json.dumps(report,indent=2));print(json.dumps(report));return report

if __name__=='__main__':install(sys.argv[1],sys.argv[2])
