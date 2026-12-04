"""Install reviewed cache/diagnostic changes without replacing any player data."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.request
import urllib.error

REPO = Path(__file__).resolve().parents[1]

def sha(data):
    return hashlib.sha256(data).hexdigest()

def plan(root):
    result = {}
    manifest = json.loads((REPO/'maintenance/native-performance-fixes/remaining-20261204.json').read_bytes())
    for name, patch in manifest.items():
        dest = root/name
        old = dest.read_bytes()
        if sha(old) == patch['after_sha256']:
            continue
        assert sha(old) == patch['before_sha256'], 'Source changed: '+name
        text = old.decode()
        for chunk in patch['chunks']:
            assert text.count(chunk['old']) == 1, 'Ambiguous patch: '+name
            text = text.replace(chunk['old'], chunk['new'], 1)
        data = text.encode()
        assert sha(data) == patch['after_sha256'], 'Output mismatch: '+name
        result[dest] = data
    files = {
        'maintenance/native-performance-fixes/ark-token-cache.mjs': ('public/scripts/ark-token-cache.mjs', None),
        'maintenance/native-performance-fixes/ark-token-cache-worker.mjs': ('public/scripts/ark-token-cache-worker.mjs', None),
        'maintenance/native-performance-fixes/endpoint-timing.mjs': ('src/ark-endpoint-timing.mjs', None),
        'release.json': ('data/default-user/extensions/mmddj/release.json', 'bf792ff0046508c72ab3200651e4b5a921bef22f27dbcd0e2f9012c80325ab98'),
    }
    before = {'monitor.js':'5cab8b60bd08a7cac8706348437ab6a09db33d10aab0e99fc9b3b3c2a1f28ccc',
              'index.js':'3a7141cacbf504cfaecf9a7641c1ac1161bcac0a0b6159489ba213bb6131df98',
              'manifest.json':'1681560869bddf34040030cf2daa4525722dd2e1a5ab20348143448433ac5a5e'}
    for name, expected in before.items():
        for directory in ['ark-performance-monitor','mmddj/extensions/ark-performance-monitor']:
            files['extensions/ark-performance-monitor/'+name+'|'+directory] = ('data/default-user/extensions/'+directory+'/'+name, expected)
    for name, (dest, expected) in files.items():
        data = (REPO/name.split('|')[0]).read_bytes()
        target = root/dest
        old = target.read_bytes() if target.exists() else None
        assert old == data or (sha(old) == expected if old is not None else expected is None), 'Source changed: '+dest
        if old != data:
            result[target] = data
    # Dependencies are available before their importers, including while a browser refreshes.
    return dict(sorted(result.items(), key=lambda pair:pair[0].name not in ['ark-token-cache.mjs','ark-token-cache-worker.mjs','ark-endpoint-timing.mjs']))

def ready():
    for _ in range(40):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8000/csrf-token',timeout=2) as response:
                if response.status == 200:
                    return
        except urllib.error.HTTPError as error:
            if error.code in [401,403]:
                return
        except OSError:
            pass
        time.sleep(.5)
    raise RuntimeError('Service did not become ready')

def install(root, restart=True):
    root = Path(root).resolve()
    pending = plan(root)
    originals = {path:path.read_bytes() if path.exists() else None for path in pending}
    applied = []
    restart_needed = restart and any(path.is_relative_to(root/'src') for path in pending)
    try:
        for path, data in pending.items():
            assert (path.read_bytes() if path.exists() else None) == originals[path], 'Concurrent source edit'
            temporary = path.with_name(path.name+'.performance.tmp')
            try:
                temporary.write_bytes(data)
                os.chmod(temporary,path.stat().st_mode if path.exists() else 0o644)
                os.replace(temporary,path)
                applied.append(path)
            finally:
                temporary.unlink(missing_ok=True)
        for path in pending:
            if path.suffix in ['.js','.mjs']:
                subprocess.run(['node','--check',str(path)],cwd=root,check=True,capture_output=True)
        if restart_needed:
            subprocess.run(['supervisorctl','restart','SillyTavern:SillyTavern_00'],check=True,capture_output=True)
            ready()
        assert all(path.read_bytes() == data for path,data in pending.items())
    except BaseException:
        for path in reversed(applied):
            if originals[path] is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(originals[path])
        if restart_needed:
            subprocess.run(['supervisorctl','restart','SillyTavern:SillyTavern_00'],check=False,capture_output=True)
        raise
    return {'monitor':'1.0.3','changed_files':{str(p.relative_to(root)):sha(data) for p,data in pending.items()},
            'restart':restart_needed,'player_data_writes':0,'model_calls':0}

if __name__ == '__main__':
    print(json.dumps(install(sys.argv[1]),ensure_ascii=False))
