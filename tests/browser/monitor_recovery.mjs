import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {chromium} from 'file:///C:/Users/86157/Desktop/明日方舟_使用包/08_运维与验收/browser_test_deps/node_modules/playwright-core/index.mjs';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const server=spawn(process.execPath,[repo+'/tests/browser/p0/server.cjs'],{cwd:repo,stdio:['ignore','pipe','pipe']});
const port=await new Promise((resolve,reject)=>{let s='';server.stdout.on('data',b=>{s+=b;const m=s.match(/"port":(\d+)/);if(m)resolve(m[1]);});setTimeout(()=>reject(Error('server_timeout')),10000).unref();});
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
let count=0;function check(name,ok){if(!ok)throw Error(name);console.log('PASS '+name);count++;}
try{
 const context=await browser.newContext();const page=await context.newPage();
 const base='http://127.0.0.1:'+port;
 await page.goto(base+'/extensions/ark-performance-monitor/export.html');
 await page.waitForFunction(()=>!document.querySelector('#status').textContent.includes('正在查找'));
 check('empty export page reports absent data honestly',(await page.locator('#status').innerText()).includes('没有监测数据库'));
 check('empty export does not create a database',await page.evaluate(async()=>!(await indexedDB.databases()).some(x=>x.name==='ark-performance-monitor-v1')));
 await page.goto(base+'/tests/browser/monitor.html');await page.waitForFunction(()=>window.monitorReady);
 await page.waitForSelector('#ark-performance-settings');
 check('repaired monitor reports 1.0.3',await page.evaluate(()=>window.__ARK_PERFORMANCE_MONITOR__.version==='1.0.3'));
 await page.evaluate(()=>document.querySelector('#ark-performance-settings').remove());
 await page.waitForSelector('#ark-performance-settings');check('removed settings entry is remounted',true);
 await page.evaluate(()=>{document.querySelector('#api-settings').click();return window.__ARK_PERFORMANCE_MONITOR__.flush();});
 await page.goto(base+'/extensions/ark-performance-monitor/export.html');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('找到'));
 check('recovery reads prior monitor records',true);
 check('recovery does not start collection',await page.evaluate(()=>!window.__ARK_PERFORMANCE_MONITOR__));
 const download=page.waitForEvent('download');await page.locator('#export').click();
 const file=await download;const stream=await file.createReadStream();let s='';for await(const b of stream)s+=b.toString();
 const report=JSON.parse(s);check('download has usable records',report.records.some(x=>x.kind==='interaction')&&report.recovery_export===true);
 console.log(count+'/'+count+' recovery checks passed');
}finally{await browser.close();server.kill();}
