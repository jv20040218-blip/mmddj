'use strict';
function patchDuplicateMounts(source) {
  let result = source;
  for (const [handler, instance, className] of [
    ['bi', 'di', 'ark-startup-mount-point'],
    ['gi', 'pi', 'ark-return-btn-mount-point']
  ]) {
    const anchor = handler + '=e=>{';
    const guard = "var __arkTarget=e&&e.detail&&e.detail.containerEl;if(!__arkTarget||!__arkTarget.isConnected)return;" +
      "var __arkExisting=__arkTarget.querySelector('." + className + "');" +
      'if(__arkExisting&&__arkExisting.firstElementChild&&' + instance + ')return;' +
      'if(__arkExisting)__arkExisting.remove();';
    if (result.includes(anchor + guard)) continue;
    if (result.split(anchor).length !== 2) throw Error('Unexpected mount handler ' + handler);
    result = result.replace(anchor, anchor + guard);
  }
  const oldHealth = "      if(mes.querySelector('.ark-startup-mount-point, .ark-return-btn-mount-point')) return;\n      var i=SillyTavern.chat[0].swipe_id||0;";
  const newHealth = "      var i=SillyTavern.chat[0].swipe_id||0;\n      var active=mes.querySelector(i===0?'.ark-startup-mount-point':'.ark-return-btn-mount-point');\n      if(active&&active.firstElementChild) return;";
  if (result.includes(oldHealth)) result = result.replace(oldHealth, newHealth);
  else if (!result.includes(newHealth)) throw Error('Unexpected mount health check');
  return result;
}
module.exports = {patchDuplicateMounts};
