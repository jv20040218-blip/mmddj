"""Guarded point deployment of the standalone reply diagnostics; no player writes."""
from pathlib import Path
import hashlib
import json
import os
import sys
import time
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def install(root, archive):
    root = Path(root).resolve()
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read('install.json'))
        pending = []
        for folder, expected in manifest['folders'].items():
            assert folder in {'ark-performance-monitor', 'mmddj/extensions/ark-performance-monitor'}
            for name in manifest['files']:
                assert name in {'index.js', 'manifest.json', 'monitor.js', 'reply-timing.js', 'reply.html'}
                target = root/'data/default-user/extensions'/folder/name
                old = target.read_bytes() if target.exists() else None
                new = z.read(name)
                assert sha(new) == manifest['files'][name]
                assert (old is None and name not in expected) or (old is not None and sha(old) in {expected.get(name), sha(new)}), 'Code changed: '+str(target)
                pending.append((target, old, new))
    backup = root.parent/'.ark-story-deploy-backup'/('reply-timing-20261207-'+str(time.time_ns()))
    backup.mkdir(parents=True)
    for target, old, _ in pending:
        if old is not None:
            dest = backup/target.relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(old)
    applied = []
    try:
        for target, old, new in pending:
            assert (target.read_bytes() if target.exists() else None) == old, 'Concurrent code edit'
            temporary = target.with_name(target.name+'.reply-install.tmp')
            stat = target.stat() if target.exists() else target.parent.stat()
            try:
                temporary.write_bytes(new)
                os.chmod(temporary, stat.st_mode if old is not None else 0o644)
                os.chown(temporary, stat.st_uid, stat.st_gid)
                os.replace(temporary,target)
                applied.append((target,old,new))
            finally:
                temporary.unlink(missing_ok=True)
        assert all(target.read_bytes()==new for target,_,new in pending)
    except BaseException:
        # Roll back only our own code bytes, and never overwrite a newer external edit.
        for target,old,new in reversed(applied):
            if target.read_bytes()!=new:
                continue
            if old is None:
                target.unlink()
            else:
                target.write_bytes(old)
        raise
    return {'version':'1.0.4','reply_detector':'1.0.0','backup':str(backup),
            'files':{str(t.relative_to(root)):sha(new) for t,_,new in pending},
            'player_data_writes':0,'restart':False,'model_calls':0}


if __name__ == '__main__':
    print(json.dumps(install(*sys.argv[1:])))
