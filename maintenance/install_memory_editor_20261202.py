"""Install reviewed memory editor frontend and patch only the new card's runtime."""
from pathlib import Path
import base64, hashlib, json, struct, subprocess, sys, zlib

repo=Path(__file__).resolve().parents[1]
st=Path(sys.argv[1]).resolve()
user=st/'data/default-user'
runtime=(repo/'runtime-v1.9.7.mjs').read_text(encoding='utf-8')
release=json.loads((repo/'release.json').read_text())
assert hashlib.sha256(runtime.encode()).hexdigest()==release['card_script_sha256']
assert (user/'settings.json').is_file()

def patch_card(blob):
    chunks=[];pos=8;patched=0
    assert blob[:8]==b'\x89PNG\r\n\x1a\n'
    while pos<len(blob):
        length=struct.unpack('>I',blob[pos:pos+4])[0]
        kind=blob[pos+4:pos+8];data=blob[pos+8:pos+8+length]
        if kind==b'tEXt' and data.split(b'\0',1)[0] in (b'chara',b'ccv3'):
            keyword,encoded=data.split(b'\0',1);card=json.loads(base64.b64decode(encoded))
            scripts=card.get('data',{}).get('extensions',{}).get('tavern_helper',{}).get('scripts',[])
            selected=[s for s in scripts if str(s.get('name','')).startswith('ARK_UI')]
            assert len(selected)==1,'Unexpected script layout; refusing to replace card'
            selected[0]['content']=runtime
            data=keyword+b'\0'+base64.b64encode(json.dumps(card,ensure_ascii=False,separators=(',',':')).encode())
            patched+=1
        chunks.append(struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff))
        pos+=length+12
    assert patched and pos==len(blob)
    return blob[:8]+b''.join(chunks)

card=user/'characters/ark-story-v1.9.7.png'
protected=[user/'settings.json']
for name in ('chats','group chats','worlds','characters'):
    protected.extend(p for p in (user/name).rglob('*') if p.is_file() and p!=card)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
before={str(p):sha(p) for p in protected}
pending={}
extension=user/'extensions/arknights-copy-worldbook'
assert extension.is_dir(),'Existing independent entry extension missing'
for name in ('index.js','core.bundle.js','manifest.json'):
    pending[extension/name]=(repo/'extensions/arknights-copy-worldbook'/name).read_bytes()
pending[card]=patch_card(card.read_bytes()) if card.exists() else (repo/'cards/ark-story-v1.9.7.png').read_bytes()
originals={p:p.read_bytes() if p.exists() else None for p in pending}
try:
    for p,data in pending.items():p.write_bytes(data)
    assert all(p.read_bytes()==data for p,data in pending.items())
    assert before=={str(p):sha(p) for p in protected},'Player files changed'
    print(json.dumps({'ok':True,'protected_files':len(before),'changed_files':len(pending),'runtime_sha256':release['card_script_sha256'],'build':release['build_id']}))
except BaseException:
    for p,data in originals.items():
        if data is None:p.unlink(missing_ok=True)
        else:p.write_bytes(data)
    raise
