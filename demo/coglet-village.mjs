#!/usr/bin/env node
// Owned demo only: six real independent WASM guests, one Paper connection.
// Owner helper is currently menu-only; no claim of physical helper integration.
import {writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {joinOwner} from '../driver/src/owner.mjs';
import {Rcon} from '../driver/src/rcon.mjs';
import {Connector,endpointConfig} from '../driver/src/client.mjs';
import {buildVillage} from '../packs/demo-town/build-village.mjs';
import {PaperObservations} from '../coglets/minecraft-villager/runtime/paper-observations.mjs';
import {VillageSupervisor} from '../coglets/minecraft-villager/runtime/supervisor.mjs';
import {OwnerHelper} from '../coglets/minecraft-villager/runtime/helper.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const state=resolve(process.env.CRAFTMAX_VILLAGE_RUN??'');
if(!process.env.CRAFTMAX_VILLAGE_RUN||process.env.MC_HOST!=='127.0.0.1')throw Error('owned loopback run required');
const recorded=process.argv.includes('--recorded');
if(!recorded&&!process.env.CRAFTMAX_MODEL_MODULE)throw Error('Select --recorded explicitly or CRAFTMAX_MODEL_MODULE (trusted local model capability)');
const models=new Map();
const model=recorded?async({alias})=>{
  // Explicit deterministic MODEL FIXTURE; only each WASM guest chooses actions.
  const n=models.get(alias)??0;models.set(alias,n+1);
  return {landmark:n%5,line:null};
}:(await import(pathToFileURL(resolve(process.env.CRAFTMAX_MODEL_MODULE)).href)).default;
if(typeof model!=='function')throw Error('model module must export default async function');
let r,owner,setup,source,supervisor,helper,stopping=false,failure=null;
const fence=error=>{
  failure??=error;
  // Global physical fence always precedes native cleanup.
  setup?.close();void supervisor?.close();
};
let stop;const stopped=new Promise(resolve=>{stop=resolve;});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop());
try {
  r=await Rcon.connect({host:'127.0.0.1',port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD});
  const roster=await buildVillage(r);
  owner=await joinOwner({host:'127.0.0.1',port:Number(process.env.MC_PORT)});
  owner.bot.once('end',()=>{if(!stopping){fence(Error('demo owner disconnected'));stop();}});
  await r.run('gamemode creative Owner');await r.run('tp Owner 5.0 78.0 10.0');
  const command=async(line,word)=>{
    const response=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{owner.bot.off('messagestr',hear);reject(Error('owner setup refused'));},5000);
      const hear=text=>{if(text.includes(word)){clearTimeout(timer);owner.bot.off('messagestr',hear);resolve();}};
      owner.bot.on('messagestr',hear);
    });owner.bot.chat(line);await response;
  };
  await command('/helper claim','claimed');
  setup=new Connector({...endpointConfig(),pace:true});await setup.connect();
  await command('/helper spawn Pip','spawned');
  const appeared=await setup.next(m=>m.method==='body.appeared'&&m.params.data.name==='[AI] Pip');
  const player=appeared.params.data.owner.player;
  if(!/^p_[A-Za-z0-9_-]{1,126}$/.test(player??''))throw Error('missing authenticated owner');
  const helperRoster={player,bodies:[{body:appeared.params.body,target:'owned-paper',class:'allay',actuator:`coglet:${randomBytes(32).toString('hex')}`}]};
  // The helper host explicitly does NOT enroll these physical actuator identities.
  await writeFile(join(state,'helper-roster.json'),JSON.stringify(helperRoster),{mode:0o600});
  setup.close();await setup.whenClosed();setup=null;
  source=await PaperObservations.connect({host:'127.0.0.1',port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD,bodies:roster.villagers.map(v=>v.id)});
  const guest=join(root,'coglets/minecraft-villager');
  supervisor=await VillageSupervisor.start({binary:join(guest,'host/target/debug/serve-body'),
    wasm:join(guest,'target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm'),
    sourceArchive:join(state,'villager-source.tar'),recipe:join(state,'recipe'),policy:join(state,'policy'),
    stateDirectory:join(state,'villagers'),textRoot:join(state,'text'),endpoint:endpointConfig(),route:recorded?'recorded-demo':'installed-model',
    villagers:roster.villagers.map(v=>({alias:v.name.toLowerCase(),body:v.id,target:'owned-paper',persona:join(guest,`personas/${v.name.toLowerCase()}.json`)})),observations:source,model});
  helper=await OwnerHelper.start({binary:join(guest,'host/target/debug/serve-helper'),args:[
    join(root,'coglets/minecraft-helper/target/wasm32-wasip1/release/minecraft_helper.wasm'),
    join(state,'helper-roster.json'),join(state,'helper-source.tar'),join(state,'recipe'),join(state,'policy'),join(state,'helper')],onLoss:error=>{fence(error);stop();}});
  // Exercise the helper's genuine native command-seat assignment/completion.
  const clock=await helper.exchange({op:'clock'}),config=helper.config;
  const catalog=(await readFile(join(root,'coglets/minecraft-helper/helper.catalog.v1.sha256'),'utf8')).trim();
  const menu=await helper.exchange({op:'command',correlation_id:randomBytes(16).toString('hex'),intent:{
    request:randomBytes(16).toString('hex'),owner:config.owner,executor:config.executor,body:'h_helper',target:'owner-seat',
    turn:randomBytes(16).toString('hex'),call:randomBytes(16).toString('hex'),epoch:1,deadline:clock.logical_time_us+30_000_000,
    catalog,kind:'minecraft.helper.command',payload:{command:'menu',body:appeared.params.body}}});
  if(menu.report?.status!=='succeeded')throw Error('native helper menu did not succeed');
  helper.run();supervisor.run();
  const result={ready:true,guests:6,villagers:supervisor.identities,owner_helper:{physical_actuation:false,menu_report:menu.report.status},model:recorded?'recorded-fixture':'installed-module',paper:'1.21.8',max_helpers_per_owner:3};
  await writeFile(join(state,'ready.json'),JSON.stringify(result),{mode:0o600});
  console.log('Six real WASM guests ready. Owner helper: menu-only, physical commands unavailable. Model: '+result.model);
  const check=setInterval(()=>{if(!supervisor.active){failure??=supervisor.fault??Error('village stopped');stop();}},100);
  let smoke;
  if(process.argv.includes('--smoke'))smoke=setTimeout(stop,15000);
  await stopped;clearInterval(check);clearTimeout(smoke);
  if(failure)throw failure;
} finally {
  stopping=true;setup?.close();
  await supervisor?.close(); // Shared physical connection fences before native shutdown.
  source?.close();
  const helperExit=await helper?.close();
  if(helperExit&&(helperExit.code!==0||helperExit.signal))failure??=Error('owner helper did not shut down cleanly');
  owner?.quit();r?.close();
  await writeFile(join(state,'stopped.json'),JSON.stringify({stopped:!failure,helper:helperExit??null,fault:!!failure}),{mode:0o600});
  if(failure)throw failure;
}
