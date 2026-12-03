from pathlib import Path
import hashlib
import json
import shutil

root = Path(__file__).parent
output = root / 'native-fixed'
patches = {}

def change(name, action):
    source = root / 'host' / name
    before = source.read_bytes()
    text = before.decode('utf-8')
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f'{name}: expected one match for {old[:80]!r}, found {text.count(old)}')
        text = text.replace(old, new, 1)
    action(replace)
    target = output / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding='utf-8', newline='')
    patches[name] = {'before': hashlib.sha256(before).hexdigest(), 'after': hashlib.sha256(target.read_bytes()).hexdigest()}

def script(replace):
    replace("import { characterChatKey", "import './scripts/ark-world-revisions.mjs';\nimport './scripts/ark-tablet-bootstrap.mjs';\nimport {parseResponse as parseTabletChat} from './scripts/ark-tablet-parse.mjs';\nimport { characterChatKey")
    replace('let count = power_user.chat_truncation || Number.MAX_SAFE_INTEGER;',
            "let count = power_user.chat_truncation || Number.MAX_SAFE_INTEGER;\n    if (/YunTavern\\//.test(navigator.userAgent)) count = Math.min(count, 40);")
    replace('let count = messagesToLoad || power_user.chat_truncation || Number.MAX_SAFE_INTEGER;',
            "let count = messagesToLoad || power_user.chat_truncation || Number.MAX_SAFE_INTEGER;\n    if (/YunTavern\\//.test(navigator.userAgent)) count = Math.min(count, 40);")
    replace("        const result = await saveWithRevision(revisionKey,", "        if (globalThis.__ARK_TABLET_SYNC__ && await globalThis.__ARK_TABLET_SYNC__.saveChat(JSON.parse(body))) return true;\n        const result = await saveWithRevision(revisionKey,")
    replace("    console.log('Generate entered');", "    if (!dryRun) await globalThis.__ARK_TABLET_SYNC__?.ensureCloudDurable();\n    console.log('Generate entered');")
    replace("        const data = await response.json();\n        if (!isCurrentLoad()) return;", "        let data = await parseTabletChat(response);\n        if (globalThis.__ARK_TABLET_SYNC__) data = await globalThis.__ARK_TABLET_SYNC__.restoreRows(avatar, fileName, data);\n        if (!isCurrentLoad()) return;")

change('public/script.js', script)

def world(replace):
    replace("import fs from 'node:fs';", "import fs from 'node:fs';\nimport {createHash} from 'node:crypto';\nfunction worldRevision(file) {\n    try { return createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }\n    catch (error) { if (error.code === 'ENOENT') return 'new'; throw error; }\n}\nfunction guardWorld(request, response, file) {\n    const current = worldRevision(file);\n    const supplied = request.get('X-World-Revision');\n    const managed = /^ARK-ChatLore-/.test(request.body?.name || '');\n    if ((supplied !== undefined && supplied !== current) || (managed && supplied === undefined && current !== 'new')) {\n        response.status(409).json({error:'worldbook_revision_changed'}); return false;\n    }\n    return true;\n}")
    replace("    return response.send(file);", "    const filename = sanitize(`${request.body.name}.json`);\n    response.set('X-World-Revision', worldRevision(path.join(request.user.directories.worlds, filename)));\n    return response.send(file);")
    replace('    fs.unlinkSync(pathToWorldInfo);', "    if (!guardWorld(request, response, pathToWorldInfo)) return;\n    fs.unlinkSync(pathToWorldInfo);\n    response.set('X-World-Revision', 'new');")
    replace('    writeFileAtomicSync(pathToNewFile, fileContents);', "    // Managed-book imports cannot replace an existing save without its version.\n    if (/^ARK-ChatLore-/.test(worldName) && fs.existsSync(pathToNewFile)) return response.status(409).json({error:'managed_worldbook_exists'});\n    writeFileAtomicSync(pathToNewFile, fileContents);")
    replace('    writeFileAtomicSync(pathToFile, JSON.stringify(request.body.data, null, 4));', "    if (!guardWorld(request, response, pathToFile)) return;\n    writeFileAtomicSync(pathToFile, JSON.stringify(request.body.data, null, 4));\n    response.set('X-World-Revision', worldRevision(pathToFile));")

change('src/endpoints/worldinfo.js', world)
change('src/server-main.js', lambda replace: (
    replace("import fs from 'node:fs';", "import {installTabletSync} from './ark-tablet-sync/server-router.mjs';\nimport fs from 'node:fs';"),
    replace('setupPrivateEndpoints(app);', 'installTabletSync(app, {permitWrites: true});\nsetupPrivateEndpoints(app);')
))

# Bundle and owning source must move together. Preserve the original host.flush
# guarantee: a staged book is acknowledged only after saveChat confirms the pair.
bundle = 'data/default-user/extensions/arknights-copy-worldbook/core.bundle.js'
def host(replace):
    replace("async read(name) { return post('/api/worldinfo/get', { name }); },",
            "async read(name) { const staged=root.__ARK_TABLET_SYNC__?.readStaged(name); return staged || post('/api/worldinfo/get', { name }); },")
    replace("      await post('/api/worldinfo/edit', { name, data });", "      if (root.__ARK_TABLET_SYNC__ && await root.__ARK_TABLET_SYNC__.stageBook(name, data)) return;\n      await post('/api/worldinfo/edit', { name, data });")

change(bundle, host)
(output / 'hashes.json').write_text(json.dumps(patches, indent=2), encoding='utf-8')
print(json.dumps(patches, indent=2))
