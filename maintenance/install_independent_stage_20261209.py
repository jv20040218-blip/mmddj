from pathlib import Path
import copy
import hashlib
import json
import os
import sys
import time
import zipfile
sys.path.insert(0,sys.argv[2])
from merge_ark06_20261209 import read_png,write_png

root=Path(sys.argv[1]).resolve()
ext=root/'data/default-user/extensions/mmddj'
sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(sys.argv[2]) as z:
    manifest=json.loads(z.read('install.json'))
    pending=[]
    for rel,metadata in manifest['files'].items():
        assert rel in {'index.js','runtime-v1.9.7.mjs','release.json','cards/ark-story-v1.9.7.png'} or rel.startswith('extensions/ark-independent-stage/')
        assert '..' not in Path(rel).parts
        target=ext/rel;data=z.read(rel)
        assert sha(data)==metadata['new']
        old=target.read_bytes() if target.exists() else None
        assert (old is None and metadata['old'] is None) or old is not None and sha(old) in {metadata['old'],metadata['new']},'Changed deployed code: '+rel
        pending.append((target,old,data))
    card_path=root/'data/default-user/characters/ark-story-v1.9.7.png'
    original=card_path.read_bytes();card,_=read_png(original);old_card=copy.deepcopy(card)
    scripts=card['data']['extensions']['tavern_helper']['scripts']
    selected=[s for s in scripts if s.get('name','').startswith('ARK_UI')]
    assert len(selected)==1
    runtime=z.read('runtime-v1.9.7.mjs').decode()
    previous=selected[0]['content']
    assert sha(previous.encode()) in {manifest['files']['runtime-v1.9.7.mjs']['old'],sha(runtime.encode())}
    selected[0]['content']=runtime
    check=copy.deepcopy(card)
    next(s for s in check['data']['extensions']['tavern_helper']['scripts'] if s.get('name','').startswith('ARK_UI'))['content']=previous
    assert check==old_card
    pending.append((card_path,original,write_png(original,card)))
    backup=root.parent/'.ark-story-deploy-backup'/('independent-stage-20261209-'+str(time.time_ns()))
    backup.mkdir(parents=True)
    for p,old,_ in pending:
        if old is not None:
            dest=backup/p.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(old)
    (backup/'paths.json').write_text(json.dumps({str(p):old is not None for p,old,_ in pending}),encoding='utf-8')
    applied=[]
    try:
        for p,old,data in pending:
            assert (p.read_bytes() if p.exists() else None)==old,'Concurrent code edit'
            p.parent.mkdir(parents=True,exist_ok=True)
            st=p.stat() if p.exists() else ext.stat();temp=p.with_name(p.name+'.stage.tmp')
            temp.write_bytes(data);os.chmod(temp,st.st_mode if old is not None else 0o644);os.chown(temp,st.st_uid,st.st_gid);os.replace(temp,p);applied.append((p,old,data))
        assert all(p.read_bytes()==data for p,_,data in pending)
    except BaseException:
        for p,old,data in reversed(applied):
            if p.read_bytes()!=data:continue
            if old is None:p.unlink()
            else:p.write_bytes(old)
        raise
    print(json.dumps({'backup':str(backup),'files':{str(p.relative_to(root)):sha(data) for p,_,data in pending},
        'player_card_sha256':sha(pending[-1][2]),'chat_writes':0,'worldbook_writes':0,'settings_writes':0,'preset_writes':0,'model_calls':0,'restart':False}))
