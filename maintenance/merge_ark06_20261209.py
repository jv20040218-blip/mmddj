"""Three-way upstream data merge. Never execute scripts shipped in the source ZIP."""
import base64
import copy
import hashlib
import json
import struct
import zlib

MISSING = object()


def merge(old, current, new):
    if current == old:
        return copy.deepcopy(new)
    if isinstance(old, dict) and isinstance(current, dict) and isinstance(new, dict):
        result = copy.deepcopy(current)
        for key, value in new.items():
            if key not in old:
                if key not in result:
                    result[key] = copy.deepcopy(value)
            elif key in current:
                result[key] = merge(old[key], current[key], value)
        return result
    return copy.deepcopy(current)


def read_png(data):
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    chunks = []
    pos = 8
    cards = {}
    while pos < len(data):
        size = struct.unpack('>I', data[pos:pos+4])[0]
        kind, body = data[pos+4:pos+8], data[pos+8:pos+8+size]
        raw = data[pos:pos+size+12]
        assert zlib.crc32(kind+body) == int.from_bytes(raw[-4:], 'big')
        key = body.split(b'\0', 1)[0] if kind == b'tEXt' else None
        if key in (b'chara', b'ccv3'):
            cards[key] = json.loads(base64.b64decode(body.split(b'\0', 1)[1]))
        chunks.append((kind, key, raw))
        pos += size+12
    assert b'ccv3' in cards
    return cards[b'ccv3'], chunks


def write_png(original, card):
    _, chunks = read_png(original)
    encoded = base64.b64encode(json.dumps(card, ensure_ascii=False, separators=(',', ':')).encode())
    result = [original[:8]]
    for kind, key, raw in chunks:
        if key in (b'chara', b'ccv3'):
            body = key+b'\0'+encoded
            raw = struct.pack('>I', len(body))+kind+body+struct.pack('>I', zlib.crc32(kind+body))
        result.append(raw)
    return b''.join(result)


def merge_card(card, plan):
    result = copy.deepcopy(card)
    data = result['data']
    old, new = plan['old'], plan['new']
    entries = data['character_book']['entries']
    by_id = {e['id']: e for e in entries}
    assert len(by_id) == len(entries)
    changed = 0
    for previous in old['character_book']['entries']:
        uid = previous['id']
        if uid not in by_id:
            continue  # Local removal remains removed.
        before = copy.deepcopy(by_id[uid])
        incoming = new['character_book']['entries'][uid]
        merged = merge(previous, before, incoming)
        # A new release cannot change this user's existing entry switches.
        merged['enabled'] = before['enabled']
        by_id[uid].clear()
        by_id[uid].update(merged)
        changed += before != merged
    for source in new['character_book']['entries'][len(old['character_book']['entries']):]:
        row = copy.deepcopy(source)
        row['id'] = plan['id_map'][str(source['id'])]
        if row['id'] in by_id:
            assert by_id[row['id']]['comment'] == row['comment'], 'Reserved UID collision'
            continue
        if row.get('comment','').startswith('[角色]:'):
            stem=row['comment'].split(':',1)[1].split('(',1)[0]
            if any(e.get('comment','').startswith('[角色]:'+stem+'(') or e.get('comment')=='[角色]:'+stem for e in entries):
                row['enabled']=False
        if '[开局]:泰拉像差' in row.get('comment', ''):
            row['enabled'] = False  # Optional MVU mode is never activated for an existing save.
        entries.append(row)
        by_id[row['id']] = row
    greetings = data.get('alternate_greetings', [])
    for index, text in enumerate(new['alternate_greetings']):
        if index < len(old['alternate_greetings']):
            if index < len(greetings) and greetings[index] == old['alternate_greetings'][index]:
                greetings[index] = text
        elif text not in greetings:
            greetings.append(text)
    # Keep all custom code, regex, story/control rules and card identity byte-equivalent.
    for extra in plan.get('optional_scripts',[]):
        scripts=data['extensions']['tavern_helper']['scripts']
        if not any(s['id']==extra['id'] for s in scripts):scripts.append(copy.deepcopy(extra))
    for extra in plan.get('optional_regex',[]):
        rules=data['extensions'].setdefault('regex_scripts',[])
        if not any(s['id']==extra['id'] for s in rules):rules.append(copy.deepcopy(extra))
    for script in card['data']['extensions']['tavern_helper']['scripts']:
        assert next(s for s in data['extensions']['tavern_helper']['scripts'] if s['id']==script['id'])==script
    for entry in card['data']['character_book']['entries']:
        if entry['id'] >= len(old['character_book']['entries']):
            assert by_id[entry['id']] == entry
    assert len(by_id) == len(entries)
    return result, {'updated_entries': changed, 'added_entries': len(new['character_book']['entries'])-len(old['character_book']['entries']), 'entries': len(entries), 'greetings': len(greetings)}


def merge_native(book, before, after, plan):
    result = copy.deepcopy(book)
    for uid in plan['old_ids']:
        key = str(uid)
        if key not in result['entries']:
            continue
        oldrow = result['entries'][key]
        merged = merge(before['entries'][key], oldrow, after['entries'][key])
        merged['disable'] = oldrow['disable']
        merged['enabled'] = oldrow.get('enabled', not oldrow['disable'])
        result['entries'][key] = merged
    for uid in plan['id_map'].values():
        key = str(uid)
        if key in result['entries']:
            assert result['entries'][key]['comment']==after['entries'][key]['comment']
            continue
        result['entries'][key] = copy.deepcopy(after['entries'][key])
    return result
