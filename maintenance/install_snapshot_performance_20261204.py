"""Point install frontend files only. Rollback bytes stay in RAM."""
from pathlib import Path
import hashlib
import json
import os
import sys

REPO = Path(__file__).resolve().parents[1]
EXT = 'data/default-user/extensions/'
COPY = 'extensions/arknights-copy-worldbook/'
FILES = {
    COPY+'index.js': (EXT+'arknights-copy-worldbook/index.js', '11e6bf586364374900c357ab7d31b73e35a95da62339c01f9722d4b15292db98'),
    COPY+'core.bundle.js': (EXT+'arknights-copy-worldbook/core.bundle.js', 'a9cd16d1093225cd58f26994019737977d33a96db2454aa854bff7df4c9680cb'),
    COPY+'manifest.json': (EXT+'arknights-copy-worldbook/manifest.json', '0c0f80626142bec996b79ba84efcd8260d7d38056c0d1be1cc83e9e43cf4a86d'),
    COPY+'hash.worker.js': (EXT+'arknights-copy-worldbook/hash.worker.js', None),
    'clients/cloud-tavern/sync/world-revisions.mjs': ('public/scripts/ark-world-revisions.mjs', '31c00a8de867ab4d457bba5ad6a3f7acb3f3613fe0d80dba9c8c8bc392dd22ec'),
    'clients/cloud-tavern/sync/ark-snapshot-hash.mjs': ('public/scripts/ark-snapshot-hash.mjs', None),
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def install(root):
    root = Path(root).resolve()
    assert (root/'public/script.js').is_file(), 'Invalid SillyTavern root'
    pending = {}
    for src, (dest, expected) in FILES.items():
        target = root/dest
        old = target.read_bytes() if target.exists() else None
        data = (REPO/src).read_bytes()
        interim = {'index.js':'e332e43072d7272c70f712d1628974b8e69e39ebbd5e5fdb8f9d16d554eeed23', 'core.bundle.js':'05e34d1f858e5d16037d0d77e26bb4a113889b26d07cc41bccb96db7272d3ba9'}.get(target.name)
        assert old == data or (sha(old) in {expected, interim, '1f931559e0e2fb0717fa12f2e6ea68afaae8e026c9da17e4ec7493e609957a5b'} if old is not None else expected is None), 'Installed file changed: '+dest
        pending[target] = (old, data)
    applied = []
    try:
        for target, (old, data) in pending.items():
            assert (target.read_bytes() if target.exists() else None) == old, 'Concurrent edit'
            temporary = target.with_name(target.name+'.snapshot-install.tmp')
            try:
                temporary.write_bytes(data)
                os.chmod(temporary, target.stat().st_mode if target.exists() else 0o644)
                os.replace(temporary, target)
                applied.append(target)
            finally:
                temporary.unlink(missing_ok=True)
        assert all(target.read_bytes() == data for target, (_, data) in pending.items())
    except BaseException:
        for target in reversed(applied):
            old, _ = pending[target]
            if old is None:
                target.unlink(missing_ok=True)
            else:
                target.write_bytes(old)
        raise
    return {'memory_extension':'1.0.16','files':{str(t.relative_to(root)):sha(data) for t, (_, data) in pending.items()},
            'chat_worldbook_card_settings_writes':0,'restart':False,'model_calls':0}

if __name__ == '__main__':
    print(json.dumps(install(sys.argv[1]), ensure_ascii=False))
