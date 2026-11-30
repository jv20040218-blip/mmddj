'use strict';
const ROOT_SELECTORS = ['#ark-ui-root', '.ark-global-statusbar-mount-point', '.ark-story-reply-status-host', '.ark-startup-container', '.ark-story-tab', '.ark-story-status', '.ark-story-loading'];
const roots = ':is(' + ROOT_SELECTORS.join(',') + ')';
// Compiled console rules already combine ID selectors with !important.
const scope = roots + roots;
const text = ':where(:not([class*="material-symbols"]):not([class*="material-icons"]))';
const TYPOGRAPHY_CSS = `
${scope}{--font-body:SimHei,"黑体","Microsoft YaHei",sans-serif;--font-display:var(--font-body)}
${scope}${text},${scope} *${text}{font-family:var(--ark-font,system-ui,"Microsoft YaHei",sans-serif)!important;font-size:var(--ark-font-size,16px)!important;font-weight:var(--ark-font-weight,600)!important;line-height:1.65!important}
${scope} :is(h1,h2,.ark-story-title,.ark-console-heading){font-size:24px!important;line-height:1.35!important}
${scope} :is(h3,.ark-story-scene){font-size:20px!important;line-height:1.4!important}
${scope} :is(h4,h5,h6,.ark-story-preview-title,.ark-story-person){font-size:18px!important;line-height:1.45!important}
${scope} :is(button,select,summary){min-height:44px!important}
${scope} :is(button,select,input,textarea){max-width:100%;min-width:0}
${scope} :is(h1,h2,h3,h4,h5,h6,p){overflow-wrap:anywhere}
#ark-ui-root#ark-ui-root,.ark-story-tab.ark-story-tab,.ark-story-status.ark-story-status,.ark-cb.ark-cb{opacity:1!important;background-color:var(--color-surface,#17232b)!important}
#ark-ui-root :is(h1,h2,h3,h4,h5,h6,p,pre,.ark-story-note,.ark-story-goal,.ark-story-next,.ark-story-meta,.ark-story-person-state,.ark-cb-hint,.ark-cb-kv,.ark-cb-scope,.ark-cb-count),.ark-story-status :is(.ark-ss-clock,.ark-ss-progress,.ark-ss-pause){
 box-sizing:border-box;border:1px solid var(--color-outline-variant,#718694)!important;border-radius:6px;padding:6px 9px;background-color:var(--color-surface-container,#17232b)!important;opacity:1!important;overflow-wrap:anywhere;min-width:0
}
#ark-ui-root :is(h1,h2,h3,h4,h5,h6){border-inline-start:3px solid var(--color-primary,#69cdd7)!important}
#ark-ui-root :is(button,select,input,textarea){opacity:1!important}
#ark-ui-root button:disabled{border-style:dashed!important}
#ark-ui-root .ark-cb-name{background:#101a20!important;border-top:1px solid #8da4b1!important;color:#fff!important}

`;
function mountTypography(doc) {
  doc = doc.head?.ownerDocument || doc;
  if (doc.__ARK_PLUGIN_TYPOGRAPHY__) return doc.__ARK_PLUGIN_TYPOGRAPHY__;
  const style = doc.createElement('style');
  style.id = 'ark-plugin-typography';
  style.textContent = TYPOGRAPHY_CSS;
  doc.head.appendChild(style);
  const theme = doc.createElement('style');
  theme.id='ark-theme-bridge';doc.head.appendChild(theme);
  let queued=false;
  function refreshTheme() {
    queued=false;
    if(!theme.isConnected)return;
    for(const duplicate of doc.querySelectorAll('#ark-theme-bridge'))if(duplicate!==theme)duplicate.remove();
    const win=doc.defaultView;
    if(!win || !doc.body)return;
    const css=win.getComputedStyle(doc.body);
    const light=/light/.test(doc.documentElement.className+' '+doc.body.className) || css.colorScheme==='light';
    const value=(primary,secondary,fallback)=>css.getPropertyValue(primary).trim() || css.getPropertyValue(secondary).trim() || fallback;
    const fg=value('--SmartThemeBodyColor','--color-on-surface',light?'#17232b':'#edf4f6');
    const opaqueColor=(color,fallback)=>{
      const canvas=doc.createElement('canvas');canvas.width=canvas.height=1;
      const ctx=canvas.getContext('2d');if(!ctx)return fallback;
      ctx.fillStyle=color;
      const rgba=/^rgba\(([^,]+),([^,]+),([^,]+),\s*([\d.]+)\)$/.exec(ctx.fillStyle);
      if(rgba)return Number(rgba[4])>0?'rgb('+rgba.slice(1,4).join(',')+')':fallback;
      ctx.fillRect(0,0,1,1);
      const [r,g,b,alpha]=ctx.getImageData(0,0,1,1).data;
      return alpha ? 'rgb('+r+', '+g+', '+b+')' : fallback;
    };
    const bg=opaqueColor(value('--SmartThemeBlurTintColor','--color-surface',light?'#f8fafb':'#17232b'),light?'#f8fafb':'#17232b');
    const edge=opaqueColor(value('--SmartThemeBorderColor','--color-outline-variant',light?'#89969f':'#718694'),light?'#89969f':'#718694');
    const accent=value('--SmartThemeQuoteColor','--color-primary',light?'#245969':'#69cdd7');
    const reference=[...doc.querySelectorAll('summary,button,h3,h4')].find(e=>e.textContent.trim()==='历史回复快照' && !e.closest('#ark-ui-root'));
    const typography=reference ? win.getComputedStyle(reference) : css;
    const font=typography.fontFamily || 'system-ui';
    const fontSize=Math.max(14,reference?parseFloat(typography.fontSize)||14:16);
    const weight=Math.max(600,parseInt(typography.fontWeight)||600);
    const selector='#ark-ui-root#ark-ui-root,.ark-story-status.ark-story-status,.ark-story-tab.ark-story-tab,.ark-cb.ark-cb';
    theme.textContent=selector+'{--ark-font:'+font+';--ark-font-size:'+fontSize+'px;--ark-font-weight:'+weight+
      ';--color-on-surface:'+fg+';--color-on-surface-variant:'+fg+';--color-surface:'+bg+
      ';--color-surface-container:'+bg+';--color-surface-container-low:'+bg+';--color-surface-container-high:'+bg+
      ';--color-outline-variant:'+edge+';--color-primary:'+accent+';--color-on-primary:'+fg+';}'+
      '#ark-ui-root .ark-primary{background:var(--color-surface-container)!important;color:var(--color-on-surface)!important;border:2px solid var(--color-primary)!important;}';
    theme.textContent=theme.textContent.replace(/(--[a-z-]+:[^;{}]+);/g,'$1!important;');
  }
  const observer=new (doc.defaultView.MutationObserver)(()=>{if(!queued){queued=true;Promise.resolve().then(refreshTheme);}});
  for(const node of [doc.body,doc.documentElement])if(node)observer.observe(node,{attributes:true,attributeFilter:['class','style']});
  refreshTheme();
  const handle = {
    refresh: refreshTheme,
    stop() {
      observer.disconnect();theme.remove();
      if (style.parentNode) style.parentNode.removeChild(style);
      if (doc.__ARK_PLUGIN_TYPOGRAPHY__ === handle) delete doc.__ARK_PLUGIN_TYPOGRAPHY__;
    }
  };
  doc.__ARK_PLUGIN_TYPOGRAPHY__ = handle;
  return handle;
}
const api = { mountTypography };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.__ARK_UI_TYPOGRAPHY__ = api;

