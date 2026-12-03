"""Targeted native/history update and ARK_UI-only card patch."""
from pathlib import Path
import argparse
import base64
import hashlib
import json
import os
import struct
import tarfile
import zlib


def sha(data):
    return hashlib.sha256(data).hexdigest()


def patch_card(blob, expected, runtime):
    if blob[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('invalid card PNG')
    output = [blob[:8]]
    offset = 8
    count = 0
    while offset < len(blob):
        length = struct.unpack('>I', blob[offset:offset + 4])[0]
        stop = offset + length + 12
        kind = blob[offset + 4:offset + 8]
        data = blob[offset + 8:stop - 4]
        if stop > len(blob):
            raise ValueError('truncated PNG')
        if kind == b'tEXt' and data.split(b'\0', 1)[0] in (b'chara', b'ccv3'):
            key, encoded = data.split(b'\0', 1)
            card = json.loads(base64.b64decode(encoded))
            scripts = card.get('data', {}).get('extensions', {}).get('tavern_helper', {}).get('scripts', [])
            selected = [script for script in scripts if str(script.get('name', '')).startswith('ARK_UI')]
            if len(selected) != 1:
                raise ValueError('unexpected script layout')
            old = selected[0]['content']
            if sha(old.encode()) not in (expected, sha(runtime.encode())):
                raise ValueError('installed card runtime has changed')
            selected[0]['content'] = runtime
            data = key + b'\0' + base64.b64encode(json.dumps(card, ensure_ascii=False, separators=(',', ':')).encode())
            output.append(struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff))
            count += 1
        else:
            output.append(blob[offset:stop])
        offset = stop
    if not count or offset != len(blob):
        raise ValueError('card script not found')
    return b''.join(output)


def protected(root, card):
    user = root / 'data/default-user'
    files = []
    for name in ['chats', 'group chats', 'worlds', 'characters', 'presets', 'OpenAI Settings']:
        folder = user / name
        if folder.exists():
            files.extend(p for p in folder.rglob('*') if p.is_file() and p != card)
    files.extend(p for p in [user / 'settings.json', root / 'config.yaml'] if p.is_file())
    return {str(p.relative_to(root)): sha(p.read_bytes()) for p in files}


def install(root, payload, rollback=False):
    root = root.resolve(strict=True)
    contents = {}
    with tarfile.open(payload, 'r:gz') as archive:
        plan = json.load(archive.extractfile('plan.json'))
        for name, spec in plan.items():
            target = (root / name).resolve()
            if not target.is_relative_to(root):
                raise ValueError('invalid install target')
            before = target.read_bytes() if target.exists() else None
            current = sha(before) if before is not None else None
            desired = spec['before'] if rollback else spec['after']
            expected = spec['after'] if rollback else spec['before']
            if current == desired:
                continue
            if current != expected:
                raise ValueError('target changed: ' + name)
            data = archive.extractfile(('before/' if rollback else 'after/') + name).read() if desired is not None else None
            if data is not None and sha(data) != desired:
                raise ValueError('payload hash mismatch')
            contents[target] = (before, data)
        card_spec = json.load(archive.extractfile('card-plan.json'))
        card = (root / card_spec['target']).resolve()
        if not card.is_relative_to(root / 'data/default-user/characters'):
            raise ValueError('invalid card target')
        old_runtime = archive.extractfile('card-before.mjs').read().decode()
        new_runtime = archive.extractfile('card-after.mjs').read().decode()
        before = card.read_bytes()
        contents[card] = (before, patch_card(before,
            sha(new_runtime.encode()) if rollback else sha(old_runtime.encode()),
            old_runtime if rollback else new_runtime))
    original = protected(root, card)
    applied = []
    try:
        for target, (before, data) in contents.items():
            current = target.read_bytes() if target.exists() else None
            if current != before:
                raise ValueError('target changed during install')
            if data is None:
                target.unlink(missing_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                temporary = target.with_name(target.name + '.tablet-tmp')
                try:
                    with temporary.open('wb') as stream:
                        stream.write(data)
                        stream.flush()
                        os.fsync(stream.fileno())
                    os.chmod(temporary, target.stat().st_mode if target.exists() else 0o644)
                    os.replace(temporary, target)
                finally:
                    temporary.unlink(missing_ok=True)
            applied.append(target)
        if original != protected(root, card):
            raise ValueError('protected player files changed')
    except BaseException:
        for target in reversed(applied):
            data = contents[target][0]
            if data is None:
                target.unlink(missing_ok=True)
            else:
                target.write_bytes(data)
        raise
    print(json.dumps({'installed': len(applied), 'card_script_only': True, 'protected_files_unchanged': len(original), 'rollback': rollback}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('payload', type=Path)
    parser.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    install(args.root, args.payload, args.rollback)
