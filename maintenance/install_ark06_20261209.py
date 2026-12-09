from pathlib import Path
import hashlib
import json
import os
import sys
import time
import zipfile
sys.path.insert(0,sys.argv[2])
from merge_ark06_20261209 import read_png, write_png, merge_card, merge_native

root=Path(sys.argv[1]).resolve()
sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(sys.argv[2]) as z:
    plan=json.loads(z.read('plan.json'))
    before=json.loads(z.read('before-native.json'))
    after=json.loads(z.read('after-native.json'))
    target=root/'data/default-user/characters/ark-story-v1.9.7.png'
    old=target.read_bytes()
    card,_=read_png(old)
    updated,stats=merge_card(card,plan)
    name=card['data']['extensions']['world']
    assert '/' not in name and '\\' not in name
    master=root/'data/default-user/worlds'/(name+'.json')
    master_old=master.read_bytes()
    master_new=merge_native(json.loads(master_old),before,after,plan)
    ext=root/'data/default-user/extensions/mmddj'
    pending=[(target,old,write_png(old,updated)),(master,master_old,json.dumps(master_new,ensure_ascii=False,separators=(',',':')).encode())]
    for rel,src in [('cards/ark-story-v1.9.7.png','release-card.png'),('data/base_worldbook.json','base_worldbook.json'),('release.json','release.json')]:
        p=ext/rel;pending.append((p,p.read_bytes(),z.read(src)))
    frozen=ext/'data/base_worldbook.45e1537a810f.json'
    frozen_hash=sha(frozen.read_bytes())
    assert frozen_hash=='45e1537a810f956694f6db1a9df6f128fdbf0d1e6076bc0c79a2c97b699684f0'
    backup=root.parent/'.ark-story-deploy-backup'/('ark06-delta-20261209-'+str(time.time_ns()))
    backup.mkdir(parents=True)
    for p,old,_ in pending:
        dest=backup/p.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(old)
    applied=[]
    try:
        for p,old,new in pending:
            assert p.read_bytes()==old,'Concurrent edit: '+str(p)
            tmp=p.with_name(p.name+'.ark06.tmp');st=p.stat()
            tmp.write_bytes(new);os.chmod(tmp,st.st_mode);os.chown(tmp,st.st_uid,st.st_gid);os.replace(tmp,p);applied.append((p,old,new))
        assert all(p.read_bytes()==new for p,_,new in pending)
        assert sha(frozen.read_bytes())==frozen_hash
    except BaseException:
        for p,old,new in reversed(applied):
            if p.read_bytes()==new:p.write_bytes(old)
        raise
    print(json.dumps({'stats':stats,'backup':str(backup),'files':{str(p.relative_to(root)):sha(new) for p,_,new in pending},
        'immutable_snapshot_unchanged':True,'chat_writes':0,'chat_snapshot_writes':0,'runtime_writes':0,'restart':False,'model_calls':0}))
