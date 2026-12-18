// Local acceptance probe: real Chromium + Flightdeck + native daemon; loopback model/adapter.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {launch} from './examples/flightdeck/run.mjs';
const {chromium}=await import(pathToFileURL(join(process.env.TMPDIR,'settings-browser/node_modules/playwright/index.mjs')));
const {WebSocketServer}=createRequire(resolve('driver/package.json'))('ws');
const root=await mkdtemp(join(process.env.TMPDIR,'settings-gate-'));
const binary=resolve('examples/coglet-companion/target/release/craftmax-coglet-companion');
const secret='settings-probe-secret-canary';
let child,browser,ui,model,adapter;
const report={scope:'Local real-browser/native acceptance; loopback model and adapter, NOT physical live deployment',root,checks:[]};
const check=(name)=>{report.checks.push(name);console.log('PASS',name);};
async function until(fn){const end=Date.now()+30000;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,50));}throw Error('progress deadline');}
try{
 await writeFile(join(root,'token'),secret);
 adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
 adapter.on('connection',ws=>ws.on('message',raw=>{
  const v=JSON.parse(raw);
  if(v.method==='hello'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:v.id,result:{version:'0.1',session:'settings-probe'}}));
   ws.send(JSON.stringify({jsonrpc:'2.0',method:'body.appeared',params:{body:'h_pip',data:{kind:'allay',capabilities:{ops:['mc.query','mc.stop']}}}}));
   ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body:'h_pip',data:{pos:{x:1,y:70,z:2},hp:20,owner:{player:'p_owner',online:true,pos:{x:3,y:70,z:4}}}}}));
  }else ws.send(JSON.stringify({jsonrpc:'2.0',id:v.id,result:{status:'done'}}));
 }));
 const models=[];
 model=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;models.push(JSON.parse(raw));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({thought:null,reply:'Settings probe complete.',action:null,disposition:'done',construction_required:false,completion_requirements:[]})}}],usage:{prompt_tokens:10,completion_tokens:10}}));});
 await once(model.listen(0,'127.0.0.1'),'listening');
 const init=spawn(binary,['--init','--approve-bootstrap',join(root,'deck')],{stdio:'inherit'});assert.equal((await once(init,'exit'))[0],0);
 child=spawn(binary,['--daemon',join(root,'deck'),'127.0.0.1:0'],{env:{...process.env,CRAFTMAX_FABRIC_URL:`ws://127.0.0.1:${adapter.address().port}`,ADAPTER_TOKEN_FILE:join(root,'token'),CRAFTMAX_MODEL_URL:`http://127.0.0.1:${model.address().port}/v1/chat/completions`,CRAFTMAX_MODEL:'probe-default',CRAFTMAX_MODEL_KEY:secret},stdio:['ignore','pipe','pipe']});
 child.stderr.on('data',c=>process.stderr.write(c));
 let line='';const ready=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('daemon deadline')),120000);child.stdout.on('data',c=>{line+=c;if(line.includes('\n')){clearTimeout(timer);resolve(JSON.parse(line.split('\n')[0]));}});child.once('exit',code=>reject(Error(`daemon exit ${code}`)));});
 report.daemonPid=child.pid;report.ready=ready;
 const endpoint=`http://${ready.listen}`;
 ui=await launch({COGLET_DAEMON_URL:endpoint,COMMAND_DECK_PORT:'0'});
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const requests=[],responses=[],errors=[];
 page.on('request',r=>{if(new URL(r.url()).pathname==='/api/settings')requests.push({method:r.method(),body:r.postData()});});
 page.on('response',async r=>{if(new URL(r.url()).pathname==='/api/settings')responses.push(await r.text());});
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(ui.origin);await page.waitForTimeout(1500);
 assert.equal(requests.length,0);check('zero startup /api/settings requests');
 await page.click('#tab-settings');await page.waitForFunction(()=>document.querySelector('#settings-status').textContent==='Settings loaded');
 assert.deepEqual(requests.map(r=>r.method),['GET']);check('tab click lazily GETs settings once');
 await page.fill('#setting-planner-model','probe-override');await page.click('#settings-save');
 await page.waitForFunction(()=>document.querySelector('#settings-status').textContent==='Settings saved');
 const persisted=JSON.parse(await readFile(join(root,'deck/model-settings.json'),'utf8'));
 assert.equal(persisted.planner_model,'probe-override');check('browser save persists planner override');
 const turn=async()=>{const n=models.length;const r=await fetch(ui.origin+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'Say hello'})});assert.equal(r.status,200);await until(()=>models.length>n);await until(async()=>!(await(await fetch(ui.origin+'/api/overview')).json()).status.busy);return models[n].model;};
 assert.equal(await turn(),'probe-override');assert.equal(child.exitCode,null);check('next Pip planner call uses override without daemon restart');
 await page.screenshot({path:join(root,'settings-saved.png'),fullPage:true});
 await page.click('#settings-reset');await page.waitForFunction(()=>document.querySelector('#settings-status').textContent==='Defaults restored');
 const reset=JSON.parse(await readFile(join(root,'deck/model-settings.json'),'utf8'));
 assert.equal(reset.planner_model,null);assert.equal(await page.inputValue('#setting-planner-model'),'');
 assert.equal(await turn(),'probe-default');check('reset persists null and next turn uses default on same daemon');
 assert.equal(child.pid,report.daemonPid);assert.equal(child.exitCode,null);
 assert(!responses.join('').includes(secret));assert(!(await page.content()).includes(secret));assert(!(await readFile(join(root,'deck/model-settings.json'),'utf8')).includes(secret));check('canary absent from settings responses, DOM and persistence');
 assert.deepEqual(errors,[]);check('no browser page errors');
 await page.screenshot({path:join(root,'settings-reset.png'),fullPage:true});
 report.requests=requests;report.models=models.map(m=>m.model);report.result='passed';
} catch(e){report.result='failed';report.error=e.stack;process.exitCode=1;console.error(e);}
finally{await browser?.close();await ui?.close();child?.kill();if(adapter){for(const ws of adapter.clients)ws.terminate();adapter.close();}model?.closeAllConnections();model?.close();await writeFile(join(root,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',join(root,'report.json'));}
