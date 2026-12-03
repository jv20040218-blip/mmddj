"""Install only the reviewed tablet integration files. No full-package installer."""
from pathlib import Path
import argparse
import hashlib
import io
import json
import os
import tarfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def protected(root):
    user = root / 'data/default-user'
    files = []
    for folder in ['chats', 'group chats', 'worlds', 'characters', 'presets', 'OpenAI Settings']:
        base = user / folder
        if base.exists():
            files.extend(p for p in base.rglob('*') if p.is_file())
    files.extend(p for p in [user / 'settings.json', root / 'config.yaml'] if p.is_file())
    return {str(p.relative_to(root)): digest(p.read_bytes()) for p in files}


def install(root, archive_path, rollback=False):
    root = root.resolve(strict=True)
    with tarfile.open(archive_path, 'r:gz') as archive:
        plan = json.load(archive.extractfile('plan.json'))
        contents = {}
        for name, item in plan.items():
            target = (root / name).resolve()
            if not target.is_relative_to(root):
                raise ValueError('invalid install path')
            before = target.read_bytes() if target.exists() else None
            expected = item['after'] if rollback else item['before']
            desired = item['before'] if rollback else item['after']
            current = digest(before) if before is not None else None
            if current == desired:
                continue
            if current != expected:
                raise ValueError('installed file has changed: ' + name)
            data = None if desired is None else archive.extractfile(('before/' if rollback else 'after/') + name).read()
            if data is not None and digest(data) != desired:
                raise ValueError('archive content mismatch: ' + name)
            contents[target] = (before, data)
    original = protected(root)
    applied = []
    try:
        for target, (before, data) in contents.items():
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
        if original != protected(root):
            raise ValueError('protected player files changed')
    except BaseException:
        for target in reversed(applied):
            before = contents[target][0]
            if before is None:
                target.unlink(missing_ok=True)
            else:
                target.write_bytes(before)
        raise
    print(json.dumps({'installed': len(applied), 'protected_files_unchanged': len(original), 'rollback': rollback}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    install(args.root, args.archive, args.rollback)
