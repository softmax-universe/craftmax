#!/usr/bin/env node
// Owned demo only: six real independent WASM guests, one server adapter connection.
// Physical helper work uses the same authenticated connection as the villagers.
import {writeFile,appendFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {joinOwner} from '../driver/src/owner.mjs';
import {Rcon} from '../driver/src/rcon.mjs';
import {endpointConfig} from '../driver/src/client.mjs';
import {buildVillage} from '../packs/demo-town/build-village.mjs';
import {PaperObservations} from '../coglets/minecraft-villager/runtime/paper-observations.mjs';
import {VillageSupervisor} from '../coglets/minecraft-villager/runtime/supervisor.mjs';
import {OwnerHelper} from '../coglets/minecraft-villager/runtime/helper.mjs';
import {createCompanion} from '../examples/voice-companion/server.mjs';
import {openAIProvider} from '../examples/voice-companion/provider.mjs';
import {villageHost} from '../examples/voice-companion/village-host.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const state=resolve(process.env.CRAFTMAX_VILLAGE_RUN??'');
if(!process.env.CRAFTMAX_VILLAGE_RUN||process.env.MC_HOST!=='127.0.0.1')throw Error('owned loopback run required');
const recorded=process.argv.includes('--recorded');
const voice=process.argv.includes('--voice');
if(voice&&(!process.env.OPENAI_API_KEY||!/^\w{1,16}$/.test(process.env.CRAFTMAX_VOICE_ADULT_PLAYER??'')))throw Error('--voice requires server OPENAI_API_KEY and explicit CRAFTMAX_VOICE_ADULT_PLAYER');
if(!recorded&&!process.env.CRAFTMAX_MODEL_MODULE)throw Error('Select --recorded explicitly or CRAFTMAX_MODEL_MODULE (trusted local model capability)');
const adapter=process.env.CRAFTMAX_SERVER_ADAPTER??'fabric';
const target=`owned-${adapter}`;
// Fabric currently supports one helper per owner; do not wait for a refused second spawn.
const helperNames=voice&&adapter==='paper'?['[AI] Pip','[AI] Dot']:['[AI] Pip'];
const models=new Map();
const model=recorded?async({alias})=>{
  // Explicit deterministic MODEL FIXTURE; only each WASM guest chooses actions.
  const n=models.get(alias)??0;models.set(alias,n+1);
  return {landmark:n%5,line:null};
}:(await import(pathToFileURL(resolve(process.env.CRAFTMAX_MODEL_MODULE)).href)).default;
if(typeof model!=='function')throw Error('model module must export default async function');
let r,owner,source,supervisor,helper,helperSurface,companion,stopping=false,signalled=false,failure=null;
let reports=Promise.resolve();
const fence=error=>{
  failure??=error;
  // Global physical fence always precedes native cleanup.
  helperSurface?.fence();void supervisor?.close();
};
let stop;const stopped=new Promise(resolve=>{stop=resolve;});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{
  signalled=true;
  // Signals during startup/pending receipts retire physical admission now too.
  helperSurface?.fence();void supervisor?.close();stop();
});
try {
  r=await Rcon.connect({host:'127.0.0.1',port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD});
  const roster=await buildVillage(r);
  if(voice){
    const name=process.env.CRAFTMAX_VOICE_ADULT_PLAYER;
    await r.run(`op ${name}`);
    await r.run(`helper class ${name} adult`);
  }
  if(!voice)owner=await joinOwner({host:'127.0.0.1',port:Number(process.env.MC_PORT)});
  owner?.bot.once('end',()=>{if(!stopping){fence(Error('demo owner disconnected'));stop();}});
  if(!voice){await r.run('gamemode creative Owner');await r.run('tp Owner 5.0 78.0 10.0');}
  const command=async(line,word)=>{
    const response=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{owner.bot.off('messagestr',hear);reject(Error('owner setup refused'));},5000);
      const hear=text=>{if(text.includes(word)){clearTimeout(timer);owner.bot.off('messagestr',hear);resolve();}};
      owner.bot.on('messagestr',hear);
    });owner.bot.chat(line);await response;
  };
  if(!voice)await command('/helper claim','claimed');
  source=await PaperObservations.connect({host:'127.0.0.1',port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD,bodies:roster.villagers.map(v=>v.id)});
  const guest=join(root,'coglets/minecraft-villager');
  if(signalled)throw Error('demo startup interrupted');
  supervisor=await VillageSupervisor.start({binary:join(guest,'host/target/debug/serve-body'),
    wasm:join(guest,'target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm'),
    sourceArchive:join(state,'villager-source.tar'),recipe:join(state,'recipe'),policy:join(state,'policy'),
    stateDirectory:join(state,'villagers'),textRoot:join(state,'text'),endpoint:endpointConfig(),route:recorded?'recorded-demo':'installed-model',
    villagers:roster.villagers.map(v=>({alias:v.name.toLowerCase(),body:v.id,target,persona:join(guest,`personas/${v.name.toLowerCase()}.json`)})),observations:source,model});
  if(signalled)throw Error('demo startup interrupted');
  // Spawn only after the ONE shared village/action connection is installed.
  if(!voice)await command('/helper spawn Pip','spawned');
  else console.log('Join 127.0.0.1:'+(adapter==='paper'?process.env.PAPER_MC_PORT:process.env.MC_PORT)+', /helper claim, /helper spawn Pip'+(adapter==='paper'?', then /helper spawn Dot golem. Both are enrolled for this run.':'. Pip is enrolled for this Fabric run.')+' Staff must classify this player adult before browser consent.');
  let appeared;
  for(let i=0;i<(voice?12000:100);i++) {
    appeared=source.helperByName('[AI] Pip');
    if(appeared&&helperNames.every(name=>source.helperByName(name)?.owner===appeared.owner))break;
    if(voice)appeared=null;
    if(!supervisor.active)throw supervisor.fault??Error('village lost during helper discovery');
    await sleep(50);
  }
  const player=appeared?.owner;
  if(!/^p_[A-Za-z0-9_-]{1,126}$/.test(player??''))throw Error('missing authenticated owner');
  if(voice) {
    const people=roster.villagers.flatMap(v=>source.snapshot(v.id)?.players??[]);
    if(!people.some(p=>p.id===player&&p.name===process.env.CRAFTMAX_VOICE_ADULT_PLAYER))throw Error('helper owner is not the declared voice player; stand near a villager');
    await r.run(`helper class ${process.env.CRAFTMAX_VOICE_ADULT_PLAYER} adult`);
  }
  const enrolled=helperNames.map(name=>source.helperByName(name));
  if(enrolled.some(h=>!h||h.owner!==player))throw Error('enrolled helpers must belong to the same current owner');
  const helperRoster={player,bodies:enrolled.map(h=>({body:h.body,target,class:h.class}))};
  await writeFile(join(state,'helper-roster.json'),JSON.stringify(helperRoster),{mode:0o600});
  helper=await OwnerHelper.start({binary:join(guest,'host/target/debug/serve-helper'),args:[
    join(root,'coglets/minecraft-helper/target/wasm32-wasip1/release/minecraft_helper.wasm'),
    join(state,'helper-roster.json'),join(state,'helper-source.tar'),join(state,'recipe'),join(state,'policy'),join(state,'helper')],onLoss:error=>{fence(error);stop();}});
  if(signalled)throw Error('demo startup interrupted');
  helperSurface=supervisor.attachOwnerHelper(helper,completion=>{
    // Actual native-released Face reports only; never write raw owner utterances.
    reports=reports.then(()=>appendFile(join(state,'helper-reports.jsonl'),JSON.stringify(completion)+'\n',{mode:0o600}));
    void reports.catch(error=>{fence(error);stop();});
  });
  helper.run();supervisor.run();
  if(voice) {
    companion=await createCompanion({host:villageHost({supervisor,observations:source,helperSurface,player,helpers:helperRoster.bodies}),provider:openAIProvider({key:process.env.OPENAI_API_KEY})});
    console.log('Private Voice Companion link (one local browser, ten minutes): '+await companion.listen());
  }
  const menu=await helperSurface.command('menu',appeared.body);
  if(menu.report.status!=='succeeded')throw Error('native helper menu did not succeed');
  const status=await helperSurface.command('status',appeared.body);
  if(status.report.status!=='succeeded')throw Error('native helper status did not confirm');
  let smokeStop=null;
  if(process.argv.includes('--smoke')) {
    // Observe actual adapter task admission before barge-in; no timer or guest
    // proposal is treated as proof that physical follow was dispatched.
    let seen,detach;const taskSeen=new Promise(resolve=>{seen=resolve;});
    detach=source.subscribe(event=>{if(event.method==='mc.state'&&event.params.body===appeared.body&&typeof event.params.data.task==='string')seen();});
    const follow=helperSurface.command('follow',appeared.body);follow.catch(()=>{});
    let timeout;
    try {
      await Promise.race([taskSeen,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('helper follow task not observed')),15000);})]);
      const stopped=await helperSurface.command('stop',appeared.body);
      const interrupted=await follow;
      if(stopped.report.status!=='succeeded'||interrupted.report.status!=='failed')throw Error('physical Stop did not confirm cancellation');
      smokeStop=stopped.report.status;
    } finally {clearTimeout(timeout);detach();}
  }
  const result={ready:true,guests:6,villagers:supervisor.identities,owner_helper:{physical_actuation:true,
    supported_commands:['menu','follow','stop','status','come here'],menu_report:menu.report.status,status_report:status.report.status,smoke_stop_report:smokeStop},
    model:recorded?'recorded-fixture':'installed-module',adapter,minecraft:'26.4',max_helpers_per_owner:adapter==='fabric'?1:3};
  await writeFile(join(state,'ready.json'),JSON.stringify(result),{mode:0o600});
  console.log('Six real WASM guests ready. Pip: follow, stop, status, come here, menu (addressed owner chat or whisper). Model: '+result.model);
  const check=setInterval(()=>{if(!supervisor.active){failure??=supervisor.fault??Error('village stopped');stop();}},100);
  let smoke;
  if(process.argv.includes('--smoke'))smoke=setTimeout(stop,15000);
  await stopped;clearInterval(check);clearTimeout(smoke);
  if(failure)throw failure;
} catch(error) {
  failure??=error;throw error;
} finally {
  stopping=true;await companion?.close();helperSurface?.fence();
  await supervisor?.close(); // Shared physical connection fences before native shutdown.
  if(supervisor?.fault)failure??=supervisor.fault;
  source?.close();
  const helperExit=await helper?.close();
  if(helperExit&&(helperExit.code!==0||helperExit.signal))failure??=Error('owner helper did not shut down cleanly');
  try {await reports;}catch(error){failure??=error;}
  owner?.quit();r?.close();
  await writeFile(join(state,'stopped.json'),JSON.stringify({stopped:!failure,helper:helperExit??null,fault:!!failure}),{mode:0o600});
  if(failure)throw failure;
}
