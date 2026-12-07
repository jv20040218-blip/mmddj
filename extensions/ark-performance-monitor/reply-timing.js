// Independent reply diagnostics. No prompts, response text, models or credentials are retained.
const round = n => Number.isFinite(n) ? Math.round(Math.max(0,n)*10)/10 : null;
const span = (a,b) => Number.isFinite(a)&&Number.isFinite(b) ? round(b-a) : null;
const endpoints = new Set(['/api/backends/chat-completions/generate','/api/backends/text-completions/generate','/api/novelai/generate','/api/kobold/generate']);
export function summarizeReply(row) {
  const requests=row.requests || [], first=requests[0], last=requests.at(-1);
  const complete=requests.length>0 && requests.every(r=>Number.isFinite(r.body_end));
  const preparation=first && row.source!=='request_only' ? span(row.start,first.start) : null;
  const receiving=complete ? round(requests.reduce((n,r)=>n+r.body_end-r.start,0)) : null;
  const tail=complete && row.end>=Math.max(...requests.map(r=>r.body_end)) ? span(Math.max(...requests.map(r=>r.body_end)),row.end) : null;
  const stages={total_ms:span(row.start,row.end),preparation_ms:preparation,
    first_headers_ms:first?span(first.start,first.headers):null,
    first_data_ms:first?span(first.start,first.first_data):null,
    first_content_ms:span(row.start,row.first_content),receiving_ms:receiving,finishing_ms:tail};
  let verdict='证据还不完整，暂不判断';
  if(row.outcome==='stopped') verdict='本次已停止，未按正常完成判断';
  else if(row.outcome==='interrupted') verdict='本次未走完正常流程，保留已取得的分段';
  else if(row.outcome==='failed'||requests.some(r=>r.failed||r.status>=400)) verdict='请求失败；请结合状态码查看 API 链路或连接错误';
  else if(row.hidden) verdict='本次经过后台，耗时受浏览器限速影响，暂不归因';
  else if(row.overlap) verdict='存在并发请求，文字事件关联不确定，需分段查看';
  else if(complete && row.end && preparation!==null && tail!==null) {
    const local=preparation+tail;
    if(local>1500 && local>receiving*1.25) verdict='主要耗在酒馆准备／收尾流程';
    else if(receiving>2000 && receiving>local*1.5 && row.max_lag_ms<250) verdict='主要耗在 API／服务器转发／网络接收链路（初判）';
    else if(row.max_lag_ms>=250) verdict='检测到页面卡顿，API 链路与酒馆处理可能共同影响';
    else verdict=stages.total_ms<2000?'本次未见明显长等待':'耗时分散，请对照各阶段';
  }
  return {stages,verdict};
}

export function createReplyTiming(root, options={}) {
  const clock=()=>root.performance.now(), doc=root.document;
  const rows=[], inflight=new Set(), pendingPaints=new Set();
  let active=null, sequence=0, click=null, panel=null, lastRefresh=0, stopped=false, db=null, nested=0;
  let storageError='', enabled=true;
  try { enabled=root.localStorage.getItem('ark-reply-timing-enabled')!=='false'; } catch {}
  const session=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  const newRow=(type,start=clock(),source='generation_event')=>({id:session+':'+(++sequence),time:root.performance.timeOrigin+start,
    start,source,type:['normal','regenerate','swipe','continue','quiet','impersonate'].includes(type)?type:'other',
    requests:[],hidden:doc.visibilityState!=='visible',max_lag_ms:0,outcome:'running'});
  const dbReady=new Promise(resolve=>{
    if(!root.indexedDB) {storageError='浏览器不支持本地保存';resolve();return;}
    try {
      const req=root.indexedDB.open('ark-reply-timing-v1',1);
      req.onupgradeneeded=()=>{const s=req.result.createObjectStore('replies',{keyPath:'id'});s.createIndex('time','time');};
      req.onerror=()=>{storageError='本地保存不可用';resolve();};
      req.onblocked=()=>{storageError='本地记录被占用';resolve();};
      req.onsuccess=()=>{
        if(stopped){req.result.close();resolve();return;}
        db=req.result;
        const tx=db.transaction('replies'),q=tx.objectStore('replies').index('time').openCursor(null,'prev');
        q.onsuccess=()=>{const c=q.result;if(!c||rows.length>=100)return;
          if(!rows.some(r=>r.id===c.value.id)){
            const row=c.value;if(row.outcome==='running')row.outcome='interrupted';rows.push(row);
          }c.continue();};
        tx.oncomplete=()=>{rows.sort((a,b)=>b.time-a.time);rows.splice(100);resolve();};
        tx.onerror=()=>{storageError='读取历史失败';resolve();};
      };
    }catch{storageError='本地保存不可用';resolve();}
  });
  async function persist(row) {
    await dbReady;
    if(!db||stopped)return;
    try {
      const tx=db.transaction('replies','readwrite'),s=tx.objectStore('replies');s.put(structuredClone(row));
      let count=0;const q=s.index('time').openCursor(null,'prev');
      q.onsuccess=()=>{const c=q.result;if(!c)return;if(++count>100)c.delete();c.continue();};
      tx.onerror=()=>{storageError='本地保存失败';};
    }catch{storageError='本地保存失败';}
  }
  function remember(row) {
    if(!rows.includes(row)){rows.unshift(row);rows.sort((a,b)=>b.time-a.time);rows.splice(100);}
    void persist(row);
  }
  function finish(row,outcome='complete') {
    if(row.end!==undefined)return;
    row.end=clock();row.outcome=outcome;remember(row);
    if(active===row){active=null;nested=0;}
    refresh();
  }
  function eligible(input,init) {
    try {const u=new URL(typeof input==='string'||input instanceof URL?input:input.url,root.location.href);
      return u.origin===root.location.origin&&endpoints.has(u.pathname)&&String(init?.method||input?.method||'GET').toUpperCase()==='POST'?u.pathname:null;
    }catch{return null;}
  }
  function requestStarted(input,init) {
    if(!enabled||stopped)return null;
    const path=eligible(input,init);if(!path)return null;
    // Body is deliberately never read, parsed, cloned or retained.
    let row=active;
    if(!row)row=newRow('other',clock(),'request_only');
    if(row.requests.length>=20){row.overlap=true;return null;}
    if(row.requests.some(r=>r.body_end===undefined&&!r.failed))row.overlap=true;
    const r={start:clock(),path,status:null,bytes:0,chunks:0};
    row.requests.push(r);const ticket={row,r};inflight.add(ticket);
    remember(row);
    return ticket;
  }
  function bodyDone(ticket,failed=false) {
    if(ticket.r.body_end!==undefined)return;
    ticket.r.body_end=clock();ticket.r.failed=!!failed;
    inflight.delete(ticket);
    if(ticket.row.source==='request_only')finish(ticket.row,failed?'failed':'complete');
    else if(ticket.row.end!==undefined)remember(ticket.row);
  }
  function requestFailed(ticket,error) {
    if(!ticket)return;
    ticket.r.aborted=error?.name==='AbortError';bodyDone(ticket,true);
    if(ticket.row.source!=='request_only')finish(ticket.row,ticket.r.aborted?'stopped':'failed');
  }
  function responseReceived(ticket,response) {
    if(!ticket)return response;
    const {r}=ticket;r.headers=clock();r.status=response.status;void persist(ticket.row);
    if(!response.body){bodyDone(ticket,!response.ok);return response;}
    if(!root.TransformStream){r.stream_observer_unavailable=true;return response;}
    // A single pass-through, no tee, extra reader, decoding or buffering of the reply.
    const stream=response.body.pipeThrough(new root.TransformStream({
      transform(chunk,controller){
        const at=clock();if(chunk?.byteLength){const first=r.first_data===undefined;r.first_data??=at;r.last_data=at;r.chunks++;r.bytes+=chunk.byteLength;if(first)void persist(ticket.row);}
        controller.enqueue(chunk);
      },flush(){bodyDone(ticket,!response.ok);}
    }));
    // Observe cancellation/errors downstream without consuming the stream twice.
    const reader=stream.getReader();
    const observed=new root.ReadableStream({
      async pull(controller){try{const part=await reader.read();if(part.done){controller.close();return;}controller.enqueue(part.value);}
        catch(error){requestFailed(ticket,error);controller.error(error);}},
      cancel(reason){bodyDone(ticket,true);return reader.cancel(reason);}
    },{highWaterMark:0});
    const wrapped=new root.Response(observed,{status:response.status,statusText:response.statusText,headers:response.headers});
    for(const key of ['url','type','redirected'])Object.defineProperty(wrapped,key,{value:response[key]});
    return wrapped;
  }
  function event(name,args=[]) {
    if(stopped)return;
    if(name==='GENERATION_STARTED'){
      if(!enabled||args[2]===true)return;
      if(active){active.overlap=true;nested++;return;}
      const at=clock(),type=args[0];
      const fromClick=type!=='quiet'&&!args[1]?.automatic_trigger&&click!==null&&at-click<120000;
      active=newRow(type,fromClick?click:at,fromClick?'send_interaction':'generation_event');click=null;
      active.generation_started=at;remember(active);refresh();return;
    }
    if(name==='CHAT_CHANGED'){if(active)finish(active,'interrupted');click=null;nested=0;return;}
    if(!active)return;
    if(name==='STREAM_TOKEN_RECEIVED'){
      const text=args[0];
      if(typeof text==='string'&&text.length>0&&!active.overlap){active.first_content??=clock();active.last_content=clock();}
    } else if(name==='CHARACTER_MESSAGE_RENDERED') {
      active.render_event=clock();const row=active;
      const id=root.requestAnimationFrame(()=>{pendingPaints.delete(id);row.render_opportunity=clock();if(row.end!==undefined)remember(row);});pendingPaints.add(id);
    } else if(name==='GENERATION_ENDED'||name==='GENERATION_STOPPED'){
      if(nested>0){nested--;return;}finish(active,name==='GENERATION_STOPPED'?'stopped':'complete');
    }
  }
  function interaction(e) {
    if(!enabled||stopped)return;
    if(e.type==='pointerdown'&&e.target?.closest?.('#send_but'))click=clock();
    else if(e.type==='click'&&e.target?.closest?.('#send_but')){if(click===null||clock()-click>2000)click=clock();}
    else if(e.type==='keydown'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.target?.id==='send_textarea')click=clock();
  }
  function visibility(){if(doc.visibilityState!=='visible'){if(active)active.hidden=true;for(const {row} of inflight)row.hidden=true;}}
  function tick(lag=0) {
    const all=new Set([...inflight].map(t=>t.row));if(active)all.add(active);
    for(const row of all){row.max_lag_ms=Math.max(row.max_lag_ms,round(lag));if(clock()-row.start>30*60000){finish(row,'interrupted');for(const t of inflight)if(t.row===row)inflight.delete(t);}}
    if(panel?.open&&clock()-lastRefresh>1000)refresh();
  }
  const seconds=n=>n===null?'未取得':(n/1000).toFixed(2)+' 秒';
  function describe(row,container) {
    const {stages,verdict}=summarizeReply(row),title=doc.createElement('p');
    title.textContent=new Date(row.time).toLocaleString()+' · '+(row.outcome==='running'?'正在检测，已等待 '+seconds(clock()-row.start):verdict);container.append(title);
    const list=doc.createElement('dl');
    for(const [label,key] of [['总耗时','total_ms'],['发送前酒馆准备','preparation_ms'],['请求→响应头','first_headers_ms'],['请求→首批数据','first_data_ms'],['开始→首段文字','first_content_ms'],['API 请求及接收合计','receiving_ms'],['接收完→酒馆收尾完成','finishing_ms']]){
      const dt=doc.createElement('dt'),dd=doc.createElement('dd');dt.textContent=label;dd.textContent=seconds(stages[key]);list.append(dt,dd);
    }list.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 12px;margin:8px 0';container.append(list);
    const hint=doc.createElement('p');hint.textContent=(row.source==='request_only'?'此请求未关联到酒馆生成事件（可能来自插件），不估算发送前准备。 ':'')+
      (row.hidden?'本次经过后台。 ':'')+'页面最大定时延迟 '+seconds(row.max_lag_ms)+'。数据接收包含转发、网络和页面读取；首批数据可能是思考信息或保活帧，不等于第一句话。';hint.style.fontSize='0.9em';container.append(hint);
  }
  function refresh() {
    if(!panel?.isConnected)return;lastRefresh=clock();
    const status=panel.querySelector('[data-status]');status.textContent=(enabled?'自动检测已开启':'检测已暂停')+' · 只存时间与状态，最多100次'+(storageError?' · '+storageError:'');
    const results=panel.querySelector('[data-results]');results.replaceChildren();
    const latest=active||rows[0];if(latest)describe(latest,results);else results.textContent='正常发一条消息后，这里会显示分段耗时。检测本身不发送测试消息。';
    const history=panel.querySelector('[data-history]');history.replaceChildren();
    for(const row of rows.filter(r=>r!==latest).slice(0,9)){
      const d=doc.createElement('details'),s=doc.createElement('summary');s.textContent=new Date(row.time).toLocaleString()+' · '+summarizeReply(row).verdict;d.append(s);describe(row,d);history.append(d);
    }
  }
  function mount(target) {
    if(!target||stopped)return;
    if(panel?.isConnected)return;
    panel=doc.createElement('details');panel.id='ark-reply-timing-settings';panel.style.cssText='padding:10px;border:1px solid currentColor;margin:8px 0;overflow-wrap:anywhere';
    const heading=doc.createElement('summary');heading.textContent='回复耗时独立检测';
    const status=doc.createElement('p');status.dataset.status='';const results=doc.createElement('div');results.dataset.results='';
    const note=doc.createElement('p');note.textContent='用于区分酒馆准备／收尾与 API 接收链路。仅靠浏览器不能再把模型供应商、服务器转发、网络三者完全拆开。';
    const toggle=doc.createElement('button');toggle.type='button';toggle.textContent='暂停／继续检测';toggle.onclick=()=>{
      enabled=!enabled;if(!enabled&&active)finish(active,'interrupted');click=null;
      try{root.localStorage.setItem('ark-reply-timing-enabled',String(enabled));}catch{}refresh();};
    const download=doc.createElement('button');download.type='button';download.textContent='导出回复耗时';download.onclick=async()=>{
      const report=await exportReport(),url=root.URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
      const a=doc.createElement('a');a.href=url;a.download='回复耗时检测-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();root.setTimeout(()=>root.URL.revokeObjectURL(url),10000);
    };
    const history=doc.createElement('div');history.dataset.history='';panel.append(heading,status,note,results,toggle,download,history);target.append(panel);panel.addEventListener('toggle',refresh);refresh();void dbReady.then(refresh);
    const standalone=doc.createElement('a');standalone.href='/scripts/extensions/third-party/ark-performance-monitor/reply.html';standalone.target='_blank';standalone.rel='noopener';standalone.textContent='独立查看／导出页面';standalone.style.display='block';panel.append(standalone);
  }
  async function exportReport(){await dbReady;return {format:'ark-reply-timing-v1',version:'1.0.0',exported_at:new Date().toISOString(),
    notes:['不采集提示词、聊天正文、API密钥、模型名或供应商网址。','响应头不是首字；首批数据不是首段文字。','流耗时为单次下游消费观察，含页面背压；不能当作供应商纯生成耗时。','后台、并发、停止、失败单独标记；未拿到的阶段为null。','生成结束事件是酒馆流程边界，不等于所有异步保存或物理屏幕呈现完成。'],
    storage_error:storageError,records:structuredClone([...(active?[active]:[]),...rows.filter(r=>r!==active)].slice(0,100)).map(row=>({...row,...summarizeReply(row)}))};}
  return {requestStarted,responseReceived,requestFailed,event,interaction,visibility,tick,mount,exportReport,
    async stop(){if(active)finish(active,'interrupted');await dbReady;stopped=true;panel?.remove();for(const id of pendingPaints)root.cancelAnimationFrame(id);db?.close();},
    status:()=>({enabled,records:rows.length,running:!!active})};
}
