"""Exact, idempotent frontend patches. No writes to player data or legacy snapshots."""
from pathlib import Path
import hashlib,json,os

def digest(b): return hashlib.sha256(b).hexdigest()

def plan_updates(root, manifest_path=None):
    root=Path(root).resolve()
    manifest_path=Path(manifest_path) if manifest_path else Path(__file__).with_name('native-performance-fixes')/'patches.json'
    manifest=json.loads(manifest_path.read_text(encoding='utf8'))
    downstream_path=manifest_path.with_name('remaining-20261204.json')
    downstream=json.loads(downstream_path.read_bytes()) if downstream_path.exists() else {}
    pending={}
    for patch in manifest['files']:
        target=(root/patch['path']).resolve()
        assert target.is_relative_to(root), 'Invalid native patch path'
        body=target.read_bytes() if target.exists() else b'';sha=digest(body) if target.exists() else None
        downstream_hash=downstream.get(patch['path'],{}).get('after_sha256')
        if sha==patch['after_sha256'] or (sha is not None and sha==downstream_hash): continue
        variant=next((v for v in [patch,*patch.get('additional_inputs',[])] if v['before_sha256']==sha),None)
        assert variant is not None, 'Native source changed; review before updating: '+patch['path']
        text=body.decode('utf8').replace('\r\n','\n')
        for chunk in variant['chunks']:
            assert text.count(chunk['old'])==1,'Ambiguous patch: '+patch['path']
            text=text.replace(chunk['old'],chunk['new'],1)
        result=text.encode('utf8')
        assert digest(result)==patch['after_sha256'],'Native output mismatch: '+patch['path']
        pending[target]=result
    return dict(sorted(pending.items(),key=lambda item:(item[0].name!='ark-settings-save.js',item[0].name=='script.js')))

def apply_updates(root):
    pending=plan_updates(root)
    before={p:p.read_bytes() if p.exists() else None for p in pending}
    applied=[]
    try:
        for p,b in pending.items():
            tmp=p.with_name(p.name+'.ark-performance.tmp')
            try:
                tmp.write_bytes(b);os.chmod(tmp,p.stat().st_mode if p.exists() else 0o644);os.replace(tmp,p);applied.append(p)
            finally:tmp.unlink(missing_ok=True)
    except BaseException:
        for p in reversed(applied):
            if before[p] is None:p.unlink(missing_ok=True)
            else:p.write_bytes(before[p])
        raise
    return {'changed':[str(p) for p in applied]}

if __name__=='__main__':
    import sys
    print(json.dumps(apply_updates(sys.argv[1])))

