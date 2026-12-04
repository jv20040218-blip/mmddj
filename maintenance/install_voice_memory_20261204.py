"""Targeted frontend install. Retain card data and all player-owned files."""
from pathlib import Path
import base64
import copy
import hashlib
import json
import struct
import sys
import zlib


def digest(data):
    return hashlib.sha256(data).hexdigest()


def patch_card(blob, runtime):
    assert blob[:8] == b'\x89PNG\r\n\x1a\n', 'Invalid character PNG'
    result = [blob[:8]]
    position = 8
    changed = 0
    for_expected = {'825c97e231106ec1e69c26668eea041f31c61ab556d72045c4d6b1bf9918feb8', digest(runtime.encode())}
    while position < len(blob):
        length = struct.unpack('>I', blob[position:position + 4])[0]
        kind = blob[position + 4:position + 8]
        data = blob[position + 8:position + 8 + length]
        end = position + 12 + length
        assert end <= len(blob), 'Truncated PNG'
        if kind == b'tEXt' and data.split(b'\0', 1)[0] in (b'chara', b'ccv3'):
            keyword, encoded = data.split(b'\0', 1)
            card = json.loads(base64.b64decode(encoded))
            before = copy.deepcopy(card)
            scripts = card['data']['extensions']['tavern_helper']['scripts']
            matches = [script for script in scripts if str(script.get('name', '')).startswith('ARK_UI')]
            assert len(matches) == 1, 'Unexpected runtime layout'
            old = matches[0]['content']
            assert digest(old.encode()) in for_expected, 'Card changed since review'
            matches[0]['content'] = runtime
            check = copy.deepcopy(card)
            next(script for script in check['data']['extensions']['tavern_helper']['scripts'] if str(script.get('name', '')).startswith('ARK_UI'))['content'] = old
            assert check == before, 'Unrelated card fields changed'
            data = keyword + b'\0' + base64.b64encode(json.dumps(card, ensure_ascii=False, separators=(',', ':')).encode())
            result.append(struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff))
            changed += 1
        else:
            result.append(blob[position:end])
        position = end
    assert changed and position == len(blob), 'Missing card data'
    return b''.join(result)


def install(target):
    repo = Path(__file__).resolve().parents[1]
    manifest = json.loads((repo / 'voice_install_manifest.json').read_bytes())
    user = target / 'data/default-user'
    extension = user / 'extensions/mmddj'
    card = user / 'characters/ark-story-v1.9.7.png'
    assert extension.is_dir() and card.is_file(), 'Expected installed plugin and current card'
    runtime = (repo / 'runtime-v1.9.7.mjs').read_text(encoding='utf-8')
    assert digest(runtime.encode()) == manifest['runtime_sha256']
    pending = {}
    for relative, item in manifest['files'].items():
        data = (repo / relative).read_bytes()
        assert digest(data) == item['sha256'], 'Package hash mismatch: ' + relative
        destination = extension / relative
        current = destination.read_bytes() if destination.exists() else None
        expected = set(item.get('before', [])) | {item['sha256']}
        if item.get('guard'):
            assert current is not None and digest(current) in expected, 'Installed file changed: ' + relative
        pending[destination] = data
    cwb = user / 'extensions/arknights-copy-worldbook'
    assert cwb.is_dir(), 'Existing memory extension missing'
    for name in ('index.js', 'core.bundle.js', 'manifest.json', 'hash.worker.js'):
        relative = 'extensions/arknights-copy-worldbook/' + name
        data = pending[extension / relative]
        current = (cwb / name).read_bytes() if (cwb / name).exists() else None
        assert (current is None and name == 'hash.worker.js') or (current is not None and digest(current) in set(manifest['files'][relative]['before']) | {digest(data)}), 'Live memory extension changed: ' + name
        pending[cwb / name] = data
    pending[card] = patch_card(card.read_bytes(), runtime)
    originals = {path: path.read_bytes() if path.exists() else None for path in pending}
    # These settings remain outside the deployment's write set.
    settings = user / 'settings.json'
    before_settings = digest(settings.read_bytes())
    try:
        for path, data in pending.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        assert all(path.read_bytes() == data for path, data in pending.items())
        assert digest(settings.read_bytes()) == before_settings, 'Settings changed concurrently'
        print(json.dumps({'ok': True, 'files': len(pending), 'runtime_sha256': manifest['runtime_sha256'], 'card_sha256': digest(pending[card]), 'voice_version': manifest['voice_version'], 'memory_version': '1.0.15'}))
    except BaseException:
        for path, data in originals.items():
            if data is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(data)
        raise


if __name__ == '__main__':
    install(Path(sys.argv[1]).resolve())
