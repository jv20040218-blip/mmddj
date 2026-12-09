from pathlib import Path
import json
import hashlib
import sys

repo=Path(__file__).resolve().parents[1]
source=Path(sys.argv[1])
script=(source/'source-player.js').read_text(encoding='utf-8')
stage=json.loads((source/'source-stage.json').read_text(encoding='utf-8'))
out=repo/'extensions/ark-independent-stage'
out.mkdir(exist_ok=True)
(out/'stage-data.json').write_text(json.dumps(stage,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
marker='const arkRepositoryMapping=createRepositoryPortraitMapping('
p=script.index(marker)+len(marker)
catalog,length=json.JSONDecoder().raw_decode(script[p:])
(out/'portrait-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
prefix=script[:script.index(marker)].removeprefix('(()=>{"use strict";')
prefix=prefix.replace('ark_portrait_overrides_v1','ark_independent_portrait_overrides_v1')
prefix=prefix.replace('MAX_BLOB_CACHE = 240','MAX_BLOB_CACHE = 48').replace('imgCache.size > 160','imgCache.size > 48')
(out/'portrait-engine.mjs').write_text(prefix+'\nexport {createRepositoryPortraitMapping};\n',encoding='utf-8')
adapted=script.replace('const X=window.parent,Y=X.document,K=()=>X.SillyTavern.getContext(),J="storyStage";',
    'const X=window,Y=document,K=()=>X.SillyTavern.getContext(),J="storyStage";')
assert adapted!=script
start=adapted.index('const arkUpdater=(()=>{')
end=adapted.index('const Mu=P(".ss-music");',start)
adapted=adapted[:start]+'const arkUpdater={open(){}};\n'+adapted[end:]
start=adapted.index('// V2.0 启动世界书绑定自愈')
end=adapted.index('const ARK_STARTER_PRESET_KEY=',start)
adapted=adapted[:start]+adapted[end:]
start=adapted.index('async function te(')
end=adapted.index('const stageBus=K().eventSource;',start)
adapted=adapted[:start]+'''async function te(text,ticket,selection){await window.__ARK_STAGE_BRIDGE__.send(text);return Z.snapshot();}
async function ne(ticket,opts){await window.__ARK_STAGE_BRIDGE__.reroll(opts);return Z.snapshot();}
async function se(){await Z.refreshLiveForms();}
'''+adapted[end:]
start=adapted.index('async function saveStarterPresets(')
end=adapted.index('function getRerollSource(',start)
adapted=adapted[:start]+'''async function saveStarterPresets(list){
const clean=JSON.parse(JSON.stringify(Array.isArray(list)?list:[]));
localStorage.setItem(ARK_STARTER_PRESET_KEY,JSON.stringify(clean));
K().extensionSettings[ARK_STARTER_PRESET_KEY]=clean;K().saveSettingsDebounced?.();
return {cardSaved:true,note:"已保存到独立演出设置"};}
'''+adapted[end:]
adapted=adapted.replace('source:"card",figures:', 'source:"independent",listChats:undefined,openChat:undefined,newChat:undefined,figures:')
adapted=adapted.replace('if(!n.defaultView.matchMedia("(pointer: coarse)").matches)return;','return;')
adapted=adapted.replace('const loopPromise=fetchDecode(urls.loop);','const loopPromise=fetchDecode(urls.loop);loopPromise.catch(()=>{});')
adapted=adapted.replace('卡内预设','演出预设').replace('卡内自定义预设','独立演出预设')
start=adapted.index('eventOn(getButtonEvent("剧情播放器")')
adapted=adapted[:start]+'''window.__ARK_STAGE_PLAYER__={
open(mode){openStoryPlayer({openStarter:mode==='starter'});if(mode==='music')document.querySelector('.ss-player [data-action="music"]')?.click();},
refresh(){V?.chatChanged();},dispose(){V?.dispose();Q?.remove();}};
window.addEventListener('pagehide',()=>window.__ARK_STAGE_PLAYER__.dispose(),{once:true});
})();
'''
for key in ['ark_portrait_overrides_v1','ark_starter_custom_presets_v1','ark_acoustic_config_v1','ark-story-media-v1']:
    adapted=adapted.replace(key,key.replace('ark','ark_independent',1))
assert 'ensureLatestWorldBinding' not in adapted
assert '/api/characters/merge-attributes' not in adapted
assert 'createChatMessages(' not in adapted
(out/'player.js').write_text(adapted,encoding='utf-8')
(out/'source.json').write_text(json.dumps({'source':'User supplied 明日方舟V2.0 PNG','sha256':hashlib.sha256(script.encode()).hexdigest(),
    'portraits':len(catalog['records']),'image_variants':sum(len(p[3]) for r in catalog['records'] for p in r[3]),
    'integration':'lazy isolated player; no automatic binding/update, no original chat mutation'},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'portrait_records':len(catalog['records']),'player_bytes':len(adapted.encode()),'isolated':True}))
