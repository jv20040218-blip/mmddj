;(function(){
  try {
    const host=globalThis.parent?.document?globalThis.parent:globalThis;
    if(host.__ARK_INDEPENDENT_STAGE__||host.document.getElementById('ark-independent-stage-loader'))return;
    const loader=host.document.createElement('script');loader.type='module';loader.id='ark-independent-stage-loader';
    const base=host.__ARK_STORY_EXTENSION__?.base||'/scripts/extensions/third-party/mmddj/';
    loader.src=new URL('extensions/ark-independent-stage/index.js?v=1.0.0',new URL(base,host.location.href)).href;
    loader.onerror=()=>loader.remove();host.document.head.append(loader);
  } catch (_) {}
})();
