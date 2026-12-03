from pathlib import Path
import io
import json
import tarfile
import hashlib
import argparse

root = Path(__file__).parent
repo = Path('C:/Users/86157/Desktop/明日方舟_使用包/继续施工仓库')
extension = 'data/default-user/extensions/mmddj/clients/cloud-tavern/sync/'
plan = {}
payload = {}
parser = argparse.ArgumentParser()
parser.add_argument('--update-from', type=Path)
args = parser.parse_args()
previous = {}
if args.update_from:
    with tarfile.open(args.update_from, 'r:gz') as archive:
        for name in json.load(archive.extractfile('plan.json')):
            previous[name] = archive.extractfile('after/' + name).read()

def add(name, data, before=None):
    if name in previous:
        before = previous[name]
    digest = lambda value: hashlib.sha256(value).hexdigest() if value is not None else None
    plan[name] = {'before': digest(before), 'after': digest(data)}
    payload['after/' + name] = data
    if before is not None:
        payload['before/' + name] = before

for name in json.loads((root / 'native-fixed/hashes.json').read_text()):
    add(name, (root / 'native-fixed' / name).read_bytes(), (root / 'host' / name).read_bytes())
for name in ['world-revisions', 'parse-client', 'tablet-bootstrap']:
    destination = {'world-revisions': 'ark-world-revisions', 'parse-client': 'ark-tablet-parse', 'tablet-bootstrap': 'ark-tablet-bootstrap'}[name]
    add('public/scripts/' + destination + '.mjs', (root / (name + '.mjs')).read_bytes())
for name in ['server-store', 'server-router']:
    add('src/ark-tablet-sync/' + name + '.mjs', (root / (name + '.mjs')).read_bytes())
for name in ['client-store', 'client-worker', 'changes', 'tablet-adapter', 'parse-worker', 'export-local']:
    add(extension + name + '.mjs', (root / (name + '.mjs')).read_bytes())
for name in ['index.js', 'manifest.json']:
    destination = 'data/default-user/extensions/arknights-copy-worldbook/' + name
    add(destination, (repo / 'extensions/arknights-copy-worldbook' / name).read_bytes(), (root / ('old-' + name)).read_bytes())
payload['plan.json'] = json.dumps(plan, indent=2).encode()
payload['install.py'] = (root / 'install.py').read_bytes()
target = root.parent.parent / 'tablet-0100-deploy.tar.gz'
with tarfile.open(target, 'w:gz') as archive:
    for name, data in payload.items():
        info = tarfile.TarInfo(name); info.size = len(data); info.mode = 0o644
        archive.addfile(info, io.BytesIO(data))
print('Deployment payload:', target.name, target.stat().st_size, 'bytes;', len(plan), 'changed files')
