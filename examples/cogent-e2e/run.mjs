#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Connector} from '../../connector/index.mjs';
import {createTicketSink} from '../../connector/ticket-sink.mjs';
import {createLoopback} from './aide-loopback.mjs';
import {createOffline} from './offline.mjs';
import {recallRequest,novelRequest,gapRequest,source,renderChat,ticketAlias} from './demo-scenarios.mjs';
import {until} from './support.mjs';
const json=async p=>JSON.parse(await readFile(p,'utf8'));
export async function runDemo(options={}) {
  const cogletDir=resolve(options.cogletDir??process.env.COGLET_DIR??'../coglet');
  const pack=join(cogletDir,'skills/minecraft');
  try{await access(join(pack,'policy.mjs'));}catch{throw Error(`Coglet skill pack missing at ${pack}. Clone https://github.com/softmax-universe/coglet beside craftmax, or pass --coglet-dir PATH / COGLET_DIR.`);}
  const load=name=>import(pathToFileURL(join(pack,name)).href);
  const [{runPolicy,atomicJSON},{FixtureAide,config:fixtureConfig},{OPERATIONS}]=await Promise.all([load('policy.mjs'),load('tests/fixture.mjs'),load('adapter.mjs')]);
  const out=options.out?resolve(options.out):await mkdtemp(join(tmpdir(),'cogent-e2e-'));
  // Explicit output must be create-only, including empty dirs and dangling symlinks.
  // Never reuse checkpoints, skills or tickets from an uncertain prior execution.
  if(options.out) {
    try{await mkdir(out,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('output directory already exists; choose a fresh --out');throw e;}
  }
  const dataDir=join(out,'policy'),taskFile=join(out,'task.json'),synthesizedDir=join(out,'skills'),ticketPath=join(out,'tickets.jsonl');
  const controller=new AbortController();
  let fixture,loop,connector,webhook,policy,cli;
  const tickets=[],requests=[];
  try {
    if(options.offline) fixture=await createOffline({FixtureAide,fixtureConfig});
    connector=new Connector({servers:options.offline?[fixture.server]:[{id:'demo',url:`ws://127.0.0.1:${Number(process.env.ADAPTER_PORT??25680)}`,token:(await readFile(process.env.ADAPTER_TOKEN_FILE,'utf8')).trim()}],
      textSafety:{root:join(out,'text-ledger'),context:()=>({owner:fixture?.owner,available:true,policy:{data_class:'adult',mode:'blocklist-moderation',owner_online:true,reply_allowed:true,reply_chars:{adult:300,minor:120}}})}});
    if(!options.offline){const {createLive}=await import('./live.mjs');fixture=await createLive({connector,disposable:options.disposable});}
    const sink=createTicketSink({kind:'file',path:ticketPath});
    webhook=createServer(async(req,res)=>{
      try {
        if(req.method!=='POST'||req.url!=='/tickets')throw Error('wrong route');
        let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>65536)throw Error('ticket too large');}
        const record=JSON.parse(raw);
        const payload={dedupe_key:record.dedupe_key,gap_kind:record.gap_kind,target_repo:'softmax-universe/craftmax',player_request:record.request.text,
          missing_ops:record.missingOps,advertised_ops:record.advertisedOps,body_kind:'allay',summary:'Minecraft demo capability request',created_at:'2026-12-06T00:00:00.000Z'};
        const receipt=await sink.submit(payload),id=ticketAlias(receipt.ticket_id);
        tickets.push({id,...receipt});res.setHeader('Content-Type','application/json');res.end(JSON.stringify({id}));
      }catch{res.statusCode=400;res.end('{}');}
    });
    webhook.listen(0,'127.0.0.1');await once(webhook,'listening');
    const config={app:'craftmax',body:fixture.body,owner:fixture.owner,state:'mc_state',query:'mc_query',intervalMs:50,maxTicks:100,
      operations:Object.fromEntries(OPERATIONS.map(op=>[op,op.replaceAll('.','_')]))};
    let generationCalls=0,simulationCalls=0;
    const provider=async({request})=>{generationCalls++;if(request.text!==novelRequest)throw Error('deterministic demo provider only handles the marker tour');return source;};
    const simulator=async()=>{simulationCalls++;const io=new FixtureAide();io.position={x:0,y:78,z:0};return {io,config:structuredClone(fixtureConfig),verify:({io})=>io.position.x===0&&io.position.z===2&&io.calls.filter(c=>c.method==='act').length===2};};
    let nextId=0,policyError,requestWork=Promise.resolve();
    loop=await createLoopback({connector,body:fixture.body,owner:fixture.owner,renderChat,onOwnerRequest:text=>{
      const clean=text.replace(/^Pip,\s*/,'');const command={id:`request-${++nextId}`,requester:fixture.owner,text:clean};
      requestWork=requestWork.then(async()=>{await atomicJSON(taskFile,command);requests.push(command);});
      return requestWork;
    }});
    await loop.ready();await until(()=>connector.routes.has(fixture.body));
    const run=()=>runPolicy({io:loop.io,config,taskFile,dataDir,synthesizedDir,provider,simulator,signal:controller.signal,
      sink:{type:'webhook',url:`http://127.0.0.1:${webhook.address().port}/tickets`}});
    policy=run().catch(e=>{policyError=e;controller.abort();cli?.close();});
    const check=()=>{if(policyError)throw policyError;};
    if(options.interactive){
      const {createInterface}=await import('node:readline/promises');
      cli=createInterface({input:process.stdin,output:process.stdout});
      try {
        console.log('Say Pip, <request> in Minecraft, or type a request here. /refresh enables collect by restarting disposable Paper; /quit exits.');
        for await(const line of cli){check();if(line==='/quit')break;if(line==='/refresh')await fixture.refresh();else fixture.request(line);}
      }finally{cli.close();controller.abort();}
      check();return {mode:'interactive',out};
    }
    const ask=async text=>{const n=requests.length;fixture.request(text);await until(()=>{check();return requests.length>n;});return requests.at(-1);};
    const completed=async command=>until(async()=>{check();try{const checkpoint=await json(join(dataDir,'tasks',`${command.id}.json`));if(checkpoint.status==='done')return true;if(!['running','in_flight'].includes(checkpoint.status))throw Error(`task ${command.id}: ${checkpoint.status}`);return false;}catch(e){if(e.code==='ENOENT')return false;throw e;}},90000);
    const recalled=await ask(recallRequest);await completed(recalled);assert.equal(generationCalls,0);
    const novel=await ask(novelRequest);await completed(novel);assert.equal(generationCalls,1);assert.equal(simulationCalls,1);
    await access(join(synthesizedDir,'demo-marker-tour.mjs'));
    // A new request ID recalls the hot-loaded definition without generation.
    const hot=await ask(novelRequest);await completed(hot);assert.equal(generationCalls,1);
    assert.ok(!connector.routes.get(fixture.body).capabilities.ops.includes('mc.collect'),'start Paper with CRAFTMAX_COLLECT=false');
    const beforeActs=loop.acts.length;
    await ask(gapRequest);await until(()=>loop.chats.some(c=>c.raw.includes('Factory ticket')&&c.shown));
    await ask(gapRequest);await until(async()=>{check();return (await json(join(dataDir,'requests.json'))).entries[requests.at(-1).id]?.notified;});
    assert.equal(tickets.length,1);assert.equal(loop.acts.length,beforeActs);
    await fixture.refresh();
    await until(()=>{check();return loop.chats.some(c=>c.raw.includes('capability ready')&&c.shown);},300000);
    controller.abort();await policy;check();
    const pending=await json(join(dataDir,'pending-tickets.json'));
    assert.equal(pending.tickets.length,1);assert.equal(pending.tickets[0].status,'resolved');assert.equal(pending.tickets[0].notified,true);
    assert.equal(loop.acts.length,beforeActs,'capability refresh must not replay ticketed work');
    const lines=(await readFile(ticketPath,'utf8')).trim().split('\n').map(JSON.parse);assert.equal(lines.length,1);assert.deepEqual(lines[0].missing_ops,['mc.collect']);
    assert.ok(loop.registrations.some(r=>!r.actuators.some(a=>a.name==='mc_collect')));assert.ok(loop.registrations.at(-1).actuators.some(a=>a.name==='mc_collect'));
    const state=await json(join(dataDir,'requests.json'));
    assert.equal(state.entries[recalled.id].gap.kind,'matched');assert.equal(state.entries[novel.id].gap.kind,'missing_skill');assert.equal(state.entries[hot.id].gap.kind,'matched');
    const report={mode:options.offline?'offline':'paper',paths:['recall','synthesis-hot-load','ticket-refresh'],generationCalls,simulationCalls,ticketLines:lines.length,tickets,requests,
      acts:loop.acts,chats:loop.chats,registrations:loop.registrations.map(r=>r.actuators.map(a=>a.name)),physical:options.offline?null:await fixture.verify()};
    await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({status:'passed',mode:report.mode,paths:report.paths,ticketLines:1,out}));
    return report;
  } finally {
    controller.abort();cli?.close();
    // Close IO first to release pending pulls/acts, then join the policy before
    // releasing its files and fixtures. No detached writer survives an error.
    try{await loop?.close();}finally{
      try{await policy;}finally{
        connector?.stop();
        try{await fixture?.close();}finally{if(webhook)await new Promise(r=>webhook.close(r));}
      }
    }
  }
}
async function main(){
  const options={};const args=process.argv.slice(2);
  for(let i=0;i<args.length;i++){
    if(args[i]==='--offline')options.offline=true;
    else if(args[i]==='--disposable')options.disposable=true;
    else if(args[i]==='--interactive')options.interactive=true;
    else if(['--coglet-dir','--out'].includes(args[i])&&args[i+1])options[args[i]==='--out'?'out':'cogletDir']=args[++i];
    else throw Error('usage: run.mjs [--offline | --disposable] [--coglet-dir PATH] [--out FRESH_DIRECTORY]');
  }
  await runDemo(options);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
