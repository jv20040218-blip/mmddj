import fs from 'node:fs';
import path from 'node:path';
import {request as httpsRequest} from 'node:https';
export const info={id:'ark-memory-compression',name:'方舟独立记忆压缩',description:'使用服务器专用配置压缩独立角色记忆'};
// No application, response-header or response-body deadline. Disconnect still cancels upstream work.
export function requestWithoutTimeout(url,init){
  return new Promise((resolve,reject)=>{
    const request=httpsRequest(url,{method:init.method,headers:init.headers,signal:init.signal,timeout:0},response=>{
      response.setTimeout(0);
      const chunks=[];let bytes=0;
      response.on('data',chunk=>{
        bytes+=chunk.length;
        if(bytes>2097152){request.destroy(new Error('response_too_large'));return;}
        chunks.push(chunk);
      });
      response.on('error',reject);
      response.on('aborted',()=>reject(new Error('upstream_disconnected')));
      response.on('end',()=>{
        const text=Buffer.concat(chunks).toString('utf8');
        resolve({ok:response.statusCode>=200&&response.statusCode<300,status:response.statusCode,json:async()=>JSON.parse(text)});
      });
    });
    request.setTimeout(0);
    request.on('error',reject);
    request.end(init.body);
  });
}
export function createHandlers(options={}){
  const readConfig=options.readConfig||(()=>JSON.parse(fs.readFileSync(path.resolve('data/ark-memory-compression.json'),'utf8')));
  const request=options.fetch||requestWithoutTimeout;
  const running=new Set();
  function config(){
    const c=readConfig();
    if(!c.key||!c.model||!c.url)throw Error('missing_configuration');
    if(new URL(c.url).origin!=='https://api.siliconflow.cn')throw Error('unexpected_provider');
    return c;
  }
  const allowed=req=>req.user?.profile?.handle==='default-user';
  return {
    status(req,res){
      if(!allowed(req))return res.sendStatus(403);
      try{config();return res.json({configured:true});}catch{return res.status(503).json({configured:false});}
    },
    async compress(req,res){
      if(!allowed(req))return res.sendStatus(403);
      const user=req.user.profile.handle;
      if(running.has(user))return res.status(429).json({error:'已有压缩任务正在运行'});
      const messages=req.body?.messages;
      if(!Array.isArray(messages)||messages.length!==2||messages.some(m=>!['system','user'].includes(m.role)||typeof m.content!=='string')||JSON.stringify(messages).length>1000000)return res.sendStatus(400);
      let cfg;try{cfg=config();}catch{return res.status(503).json({error:'后台压缩配置尚未就绪'});}
      const controller=new AbortController();
      const disconnected=()=>{if(!res.writableEnded)controller.abort();};
      res.once?.('close',disconnected);running.add(user);
      try{
        const upstream=await request(cfg.url,{method:'POST',signal:controller.signal,
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+cfg.key},
          body:JSON.stringify({model:cfg.model,messages,temperature:0.2,max_tokens:4096,enable_thinking:false,stream:false})});
        if(!upstream.ok)return res.status(502).json({error:'压缩供应商暂时不可用',upstream_status:upstream.status});
        const data=await upstream.json(),content=data?.choices?.[0]?.message?.content;
        if(data?.choices?.[0]?.finish_reason==='length')return res.status(502).json({error:'压缩输出达到长度上限，原记忆保留，请缩小选择区间'});
        if(typeof content!=='string'||!content.trim())return res.status(502).json({error:'供应商返回空结果'});
        return res.json({choices:[{message:{content}}]});
      }catch{return res.status(502).json({error:'压缩请求未完成，原记忆保留'});}
      finally{running.delete(user);res.off?.('close',disconnected);}
    }
  };
}
export async function init(router){const h=createHandlers();router.get('/status',h.status);router.post('/compress',h.compress);}
