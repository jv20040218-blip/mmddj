"""Exact, idempotent frontend patches. No writes to player data or legacy snapshots."""
from pathlib import Path
import hashlib,json,os

def digest(b): return hashlib.sha256(b).hexdigest()

def plan_updates(root, manifest_path=None):
    root=Path(root).resolve()
    manifest_path=Path(manifest_path) if manifest_path else Path(__file__).with_name('native-performance-fixes')/'patches.json'
    manifest=json.loads(manifest_path.read_text(encoding='utf8'))
    pending={}
    for patch in manifest['files']:
        target=(root/patch['path']).resolve()
        assert target.is_relative_to(root), 'Invalid native patch path'
        body=target.read_bytes();sha=digest(body)
        if sha==patch['after_sha256']: continue
        assert sha==patch['before_sha256'], 'Native source changed; review before updating: '+patch['path']
        text=body.decode('utf8').replace('\r\n','\n')
        for chunk in patch['chunks']:
            assert text.count(chunk['old'])==1,'Ambiguous patch: '+patch['path']
            text=text.replace(chunk['old'],chunk['new'],1)
        result=text.encode('utf8')
        assert digest(result)==patch['after_sha256'],'Native output mismatch: '+patch['path']
        pending[target]=result
    return pending

def apply_updates(root):
    pending=plan_updates(root)
    before={p:p.read_bytes() for p in pending}
    applied=[]
    try:
        for p,b in pending.items():
            tmp=p.with_name(p.name+'.ark-performance.tmp')
            try:
                tmp.write_bytes(b);os.chmod(tmp,p.stat().st_mode);os.replace(tmp,p);applied.append(p)
            finally:tmp.unlink(missing_ok=True)
    except BaseException:
        for p in reversed(applied):p.write_bytes(before[p])
        raise
    return {'changed':[str(p) for p in applied]}

if __name__=='__main__':
    import sys
    print(json.dumps(apply_updates(sys.argv[1])))

