"""Install only reviewed frontend fixes; keep rollback bytes in RAM, not on disk."""
from pathlib import Path
import hashlib,json,os,sys
from native_performance_fixes import plan_updates

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def protected_files(user):
    paths=[user/'settings.json']
    for directory in ['chats','group chats','characters','worlds']:
        folder=user/directory
        if folder.is_dir():paths.extend(p for p in folder.rglob('*') if p.is_file())
    return {str(p.relative_to(user)):sha(p) for p in paths if p.is_file()}

def install(root):
    root=Path(root).resolve();repo=Path(__file__).resolve().parents[1]
    user=root/'data/default-user'
    assert (user/'settings.json').is_file(),'Invalid SillyTavern root'
    pending=plan_updates(root)
    for name in ['monitor.js','index.js','manifest.json']:
        src=repo/'extensions/ark-performance-monitor'/name
        dest=user/'extensions/ark-performance-monitor'/name
        assert dest.is_file(),'Standalone monitor must already be installed'
        body=src.read_bytes()
        if body!=dest.read_bytes():pending[dest]=body
    copy_manifest=json.loads((repo/'maintenance/native-performance-fixes/copy-entry.json').read_text(encoding='utf8'))
    for item in copy_manifest['files']:
        src=repo/'extensions/arknights-copy-worldbook'/item['path']
        dest=user/'extensions/arknights-copy-worldbook'/item['path']
        assert dest.is_file(),'Existing copy-worldbook extension required'
        current=sha(dest)
        assert current in [item['before_sha256'],item['after_sha256']], 'Copy-worldbook source changed: '+item['path']
        assert sha(src)==item['after_sha256'],'Copy-worldbook packaged hash mismatch'
        if current!=item['after_sha256']:pending[dest]=src.read_bytes()
    old={p:p.read_bytes() if p.exists() else None for p in pending}
    protected=protected_files(user)
    applied=[]
    try:
        for p,body in pending.items():
            assert (p.read_bytes() if p.exists() else None)==old[p],'File changed during deployment: '+str(p)
            tmp=p.with_name(p.name+'.ark-performance.tmp')
            try:
                tmp.write_bytes(body);os.chmod(tmp,p.stat().st_mode if p.exists() else 0o644);os.replace(tmp,p);applied.append(p)
            finally:tmp.unlink(missing_ok=True)
        assert all(p.read_bytes()==body for p,body in pending.items()),'Write verification failed'
        assert protected_files(user)==protected,'Player data changed during deployment; code rolled back'
    except BaseException:
        for p in reversed(applied):
            if old[p] is None:p.unlink(missing_ok=True)
            else:p.write_bytes(old[p])
        raise
    return {'monitor':json.loads((repo/'extensions/ark-performance-monitor/manifest.json').read_bytes())['version'],'changed_files':{str(p.relative_to(root)):sha(p) for p in pending},
            'protected_unchanged':len(protected),'cards_chats_worlds_settings_unchanged':True,
            'persistent_backup_created':False,'model_calls':0}

if __name__=='__main__':print(json.dumps(install(sys.argv[1]),ensure_ascii=False))
