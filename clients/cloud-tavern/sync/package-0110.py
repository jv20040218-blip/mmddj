from pathlib import Path
import base64
import hashlib
import io
import json
import tarfile
import argparse

sync = Path(__file__).parent
work = sync.parent.parent
candidate = Path(__file__).resolve().parents[3]
repo = candidate if (candidate / 'release.json').is_file() else Path('C:/Users/86157/Desktop/明日方舟_使用包/继续施工仓库')
baseline = sync / '0110-baseline'
plan = {}
payload = {}
parser = argparse.ArgumentParser()
parser.add_argument('--update-from', type=Path)
parser.add_argument('--output', type=Path)
args = parser.parse_args()
previous = {}
previous_runtime = None
if args.update_from:
    with tarfile.open(args.update_from, 'r:gz') as archive:
        for name in json.load(archive.extractfile('plan.json')):
            previous[name] = archive.extractfile('after/' + name).read()
        previous_runtime = archive.extractfile('card-after.mjs').read()


def add(name, data, before=None):
    if name in previous:
        before = previous[name]
    digest = lambda content: hashlib.sha256(content).hexdigest() if content is not None else None
    plan[name] = {'before': digest(before), 'after': digest(data)}
    payload['after/' + name] = data
    if before is not None:
        payload['before/' + name] = before


add('public/script.js', (sync / '0110-fixed/public/script.js').read_bytes(), (baseline / 'public/script.js').read_bytes())
add('public/scripts/ark-tablet-history.mjs', (sync / 'history-client.mjs').read_bytes())
add('src/ark-tablet-sync/history-store.mjs', (sync / 'history-store.mjs').read_bytes())
for name in ['server-router', 'server-store']:
    destination = 'src/ark-tablet-sync/' + name + '.mjs'
    add(destination, (sync / (name + '.mjs')).read_bytes(), (baseline / destination).read_bytes())
for name, destination in [
    ('tablet-adapter', 'data/default-user/extensions/mmddj/clients/cloud-tavern/sync/tablet-adapter.mjs'),
    ('tablet-bootstrap', 'public/scripts/ark-tablet-bootstrap.mjs')
]:
    add(destination, (sync / (name + '.mjs')).read_bytes(), (baseline / destination).read_bytes())
for name in ['index.js', 'data/data_manifest.json', 'data/tablet_assets.json']:
    before = (baseline / 'plugin' / name).read_bytes()
    if name == 'data/tablet_assets.json':
        previous = json.loads(before)
        current = json.loads((repo / name).read_bytes())
        previous['data_version'] = current['data_version']
        assert previous == current, 'Only data_version may change in the chunk manifest'
    add('data/default-user/extensions/mmddj/' + name, (repo / name).read_bytes(), before)

payload['plan.json'] = json.dumps(plan, indent=2).encode()
payload['install_0110.py'] = (sync / 'install_0110.py').read_bytes()
payload['card-plan.json'] = json.dumps({'target': 'data/default-user/characters/ark-story-v1.9.7.png'}).encode()
payload['card-before.mjs'] = previous_runtime or (baseline / 'runtime-v1.9.7.mjs').read_bytes()
payload['card-after.mjs'] = (repo / 'runtime-v1.9.7.mjs').read_bytes()
destination = args.output or work / 'tablet-0110-deploy.tar.gz'
with tarfile.open(destination, 'w:gz') as archive:
    for name, data in payload.items():
        info = tarfile.TarInfo(name)
        info.size = len(data)
        info.mode = 0o644
        archive.addfile(info, io.BytesIO(data))
print('Prepared', destination.name, destination.stat().st_size, 'bytes;', len(plan), 'files and ARK_UI-only card patch')
