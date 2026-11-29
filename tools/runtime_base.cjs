'use strict';
function resolveRuntimeBase(scope) {
  let parentLocation='',extensionBase='';
  try {
    parentLocation=scope.parent?.location?.href||'';
    extensionBase=scope.parent?.__ARK_STORY_EXTENSION__?.base||'';
  } catch (_) {}
  const ownLocation=scope.location?.href||'';
  for(const location of [parentLocation,ownLocation]) {
    if(!/^https?:\/\//i.test(location))continue;
    if(extensionBase) {
      try{return new URL(extensionBase,location).href;}catch(_){}
    }
    return new URL('/scripts/extensions/third-party/mmddj/',location).href;
  }
  throw Error('控制台无法确定酒馆地址，请重新打开酒馆页面');
}
module.exports={resolveRuntimeBase};
