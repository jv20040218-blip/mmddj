from pathlib import Path
import copy
import hashlib
import json
import subprocess
import sys
import zipfile
import gzip
from merge_ark06_20261209 import read_png, write_png, merge_card, merge_native

repo = Path(__file__).resolve().parents[1]
pack = repo.parent
upstream = Path(sys.argv[1])
base, _ = read_png((pack/'02_剧情资料/01_原始素材/新建文件夹 (2)/Ark_v0.3.png').read_bytes())
new, _ = read_png(upstream.read_bytes())
card_path = repo/'cards/ark-story-v1.9.7.png'
png = card_path.read_bytes()
current, _ = read_png(png)
old_data = {k: copy.deepcopy(base['data'][k]) for k in ['character_book', 'alternate_greetings']}
new_data = {k: copy.deepcopy(new['data'][k]) for k in ['character_book', 'alternate_greetings']}
assert [e['id'] for e in new_data['character_book']['entries']] == list(range(1065))
plan = {'old': old_data, 'new': new_data, 'old_ids': list(range(1012)),
        'id_map': {str(i): 3000000+i-1012 for i in range(1012,1065)}}
plan.update(optional_scripts=[],optional_regex=[])
with zipfile.ZipFile(Path.home()/'Downloads/Ark_v0.6.zip') as z:
    for info in z.infolist():
        if not info.filename.endswith('.json'):continue
        obj=json.loads(z.read(info))
        if obj.get('type')=='script':
            obj['enabled']=False;obj['button']['enabled']=False;plan['optional_scripts'].append(obj)
        elif 'findRegex' in obj:
            obj['disabled']=True;plan['optional_regex'].append(obj)
merged, stats = merge_card(current, plan)
out = repo/'maintenance/ark06_delta_20261209'
out.mkdir(exist_ok=True)
(out/'plan.json').write_text(json.dumps(plan, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
(out/'plan.json.gz').write_bytes(gzip.compress((out/'plan.json').read_bytes(),mtime=0))
for name, obj in [('before', base['data']['character_book']), ('after', merged['data']['character_book'])]:
    source = out/(name+'-embedded.json')
    source.write_text(json.dumps(obj, ensure_ascii=False), encoding='utf-8')
    code = "const f=require('fs'),n=require('./tools/native_worldbook.cjs');const b=n.toNativeWorldbook(JSON.parse(f.readFileSync(process.argv[1],'utf8')));n.validateNativeWorldbook(b);f.writeFileSync(process.argv[2],JSON.stringify(b));"
    subprocess.run(['node','-e',code,str(source),str(out/(name+'-native.json'))],cwd=repo,check=True)
before = json.loads((out/'before-native.json').read_text(encoding='utf-8'))
after = json.loads((out/'after-native.json').read_text(encoding='utf-8'))
oldbook = json.loads((repo/'data/base_worldbook.json').read_text(encoding='utf-8'))
book = merge_native(oldbook, before, after, plan)
assert all(book['entries'][k]==v for k,v in oldbook['entries'].items() if int(k)>=1012)
book_bytes = json.dumps(book, ensure_ascii=False, separators=(',', ':')).encode()
(repo/'data/base_worldbook.json').write_bytes(book_bytes)
updated = write_png(png, merged)
card_path.write_bytes(updated)
delivery = pack/'01_当前版本/明日方舟_1.9.7_Ark0.6增量版.png'
delivery.write_bytes(updated)
(Path.home()/'Desktop/明日方舟_角色卡_Ark0.6增量版.png').write_bytes(updated)
release_path = repo/'release.json'
release = json.loads(release_path.read_text(encoding='utf-8'))
release['card'].update(sha256=hashlib.sha256(updated).hexdigest(),bytes=len(updated),worldbook_entries=stats['entries'])
release['worldbook'].update(bytes=len(book_bytes),sha256=hashlib.sha256(book_bytes).hexdigest())
release['upstream_card']={'version':'Ark_v0.6','source_sha256':hashlib.sha256(upstream.read_bytes()).hexdigest(),
    'immutable_snapshot_reference':'45e1537a810f956694f6db1a9df6f128fdbf0d1e6076bc0c79a2c97b699684f0',**stats}
release['changes'].insert(0,'2026-12-09：合并Ark_v0.6资料与开局增量，保留定制界面、剧情、旧ID与独立存档；可选泰拉像差默认关闭。')
release_path.write_text(json.dumps(release,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(out/'result.json').write_text(json.dumps(stats,indent=2),encoding='utf-8')
print(json.dumps(stats))
