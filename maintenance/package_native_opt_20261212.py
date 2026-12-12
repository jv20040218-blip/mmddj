"""Compile a small guarded update from a fresh server fingerprint and the two local cards.
Run from the repository root. No private card or login is included in the payload.
"""
from pathlib import Path
from install_native_opt_20261212 import patch_card,sha
import sys,json,zipfile,subprocess
pre,previous,delivery,out=map(Path,sys.argv[1:5])
snapshot=json.loads(pre.read_text('utf-8-sig'))
runtime=Path('runtime-v1.9.7.mjs').read_text('utf8')
assert snapshot['facts']['valid_keys'] and snapshot['facts']['version']=='1.9.7'
original=previous.read_bytes()
assert sha(original)==snapshot['files']['characters/ark-story-v1.9.7.png']
old_sha=snapshot['facts']['script'][0]
card=patch_card(original,runtime,old_sha)
delivery.write_bytes(card)
manifest={'previous_runtime_sha':old_sha,'private_old':sha(original),'private_new':sha(card),'files':{}}
release=json.loads(Path('release.json').read_text('utf8'))
assert sha(runtime.encode())==release['card_script_sha256']
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for dest,old in snapshot['files'].items():
        if dest.startswith('characters/'):continue
        src=dest.removeprefix('extensions/mmddj/')
        before=subprocess.check_output(['git','show',sys.argv[5]+':'+src])
        assert old in {sha(before),sha(before.replace(b'\n',b'\r\n'))},'server mismatch: '+dest
        data=Path(src).read_bytes()
        if src=='cards/ark-story-v1.9.7.png':
            assert patch_card(before,runtime,old_sha)==data and sha(data)==release['card']['sha256']
        elif src not in z.namelist():
            z.writestr(src,data)
        manifest['files'][dest]={'source':src,'old':old,'new':sha(data)}
    z.writestr('install.json',json.dumps(manifest))
print(json.dumps({'targets':len(manifest['files'])+1,'payload':sha(out.read_bytes()),'bytes':out.stat().st_size,'private':sha(card)}))
