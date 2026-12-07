"""Install only the native snapshot reader; never write player data."""
from pathlib import Path
import hashlib
import json
import os
import sys
import time


def sha(data):
    return hashlib.sha256(data).hexdigest()


def install(root, source, expected):
    root = Path(root).resolve()
    target = root / 'public/scripts/ark-world-revisions.mjs'
    old, new = target.read_bytes(), Path(source).read_bytes()
    assert sha(old) in {expected, sha(new)}, 'Live source changed; refusing overwrite'
    backup = root.parent / '.ark-story-deploy-backup' / ('snapshot-cache-20261207-' + str(time.time_ns()))
    backup.mkdir(parents=True)
    (backup / target.name).write_bytes(old)
    assert target.read_bytes() == old, 'Concurrent code change'
    temporary = target.with_name(target.name + '.snapshot-cache.tmp')
    stat = target.stat()
    try:
        temporary.write_bytes(new)
        os.chmod(temporary, stat.st_mode)
        os.chown(temporary, stat.st_uid, stat.st_gid)
        os.replace(temporary, target)
        assert target.read_bytes() == new
    finally:
        temporary.unlink(missing_ok=True)
    return {'target': str(target), 'before_sha256': sha(old), 'sha256': sha(new),
            'bytes': len(new), 'backup': str(backup), 'player_data_writes': 0,
            'restart': False, 'model_calls': 0}


if __name__ == '__main__':
    print(json.dumps(install(*sys.argv[1:]), ensure_ascii=False))
