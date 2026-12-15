// Shared owned Paper mechanics. The supplied planner runs only after authenticated
// owner chat; stock is fixed before the baseline scan. Plans are never graded.
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {Connector} from '../../connector/index.mjs';
import {CreativeBuilds} from '../../connector/creative-build.mjs';
import {previewApproval} from '../../connector/creative-preview.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {launchPaper,ownPaperFixture,setupPaperFixture,until} from './paper-lifecycle.mjs';
import {verifyVoxelSnapshot,awaitWriterIdle} from '../pip-e2e/live.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
async function freePorts(){const servers=[];try{for(let i=0;i<3;i++){const s=createServer();servers.push(s);s.listen(0,'127.0.0.1');await once(s,'listening');}return servers.map(s=>String(s.address().port));}finally{await Promise.all(servers.map(s=>new Promise(r=>s.close(r))));}}
export function plannedPaperPort({plan,stock,mode,partialDoneControl=false}){
 const states=new Map();
 return {
  mode,
  async freshFixture({sample,caseSpec,signal}){
   const interrupt=new AbortController();
   signal=AbortSignal.any([signal,interrupt.signal]);
   const [mc,rcon,adapter]=await freePorts();
   signal.throwIfAborted();
   const state=mkdtempSync(join(tmpdir(),'bq-paper-'));
   const env={...process.env,CRAFTMAX_STATE:state,BIND:'127.0.0.1',MC_PORT:mc,RCON_PORT:rcon,ADAPTER_PORT:adapter,
    CRAFTMAX_TRANSPORT:'ws',ADAPTER_AUTH:'token',CRAFTMAX_CREATIVE_HELPER:'false',CRAFTMAX_MAX_HELPERS_PER_OWNER:'1',
    CRAFTMAX_MESH_REGISTRY:'',CRAFTMAX_MESH_SIDE:'',CRAFTMAX_MESH_PEER:'',CRAFTMAX_FIXTURE_TERRAIN:''};
   const region={min:{x:-6,y:78,z:-6},max:{x:5,y:89,z:5}},f={worldId:state,region,groundY:77,env,receipts:[],actionIds:new Set(),events:[],closed:false,caseSpec};
   f.close=ownPaperFixture(f);
   f.abort=reason=>interrupt.abort(reason);
   await setupPaperFixture(async()=>{
    signal.throwIfAborted();
    f.launch=launchPaper(root,env);
    await f.launch.ready;
    signal.throwIfAborted();
    const client=await Rcon.connect({host:'127.0.0.1',port:Number(rcon),password:readFileSync(join(state,'rcon.secret'),'utf8').trim(),signal});
    if(signal.aborted){client.close();signal.throwIfAborted();}
    f.rcon=client;
    const owner=await joinOwner({host:'127.0.0.1',port:Number(mc),signal});
    if(signal.aborted){owner.quit();signal.throwIfAborted();}
    f.owner=owner;
    const lines=[];f.owner.bot.on('messagestr',text=>{lines.push(text);if(text.startsWith('helper:'))console.log('BQ fixture owner:',text);});
    await f.rcon.run('gamemode creative Owner');
    // The flat generator surface is y=76; install the advertised y=77 fixture floor.
    // RCON prepares fixtures only, before owner chat and the baseline scan.
    await f.rcon.run('fill -7 77 -7 6 77 8 stone');
    await f.rcon.run('tp Owner 0 78 0');
    await f.rcon.run('gamerule doMobSpawning false');await f.rcon.run('gamerule randomTickSpeed 0');
    await until(()=>Math.abs(f.owner.bot.entity.position.y-78)<0.1,signal);
    f.owner.bot.chat('/helper claim');await until(()=>lines.some(x=>/claimed/i.test(x)),signal);
    signal.throwIfAborted();
    f.connector=new Connector({servers:[{id:'bq-owned',url:`ws://127.0.0.1:${adapter}`,token:readFileSync(join(state,'adapter.token'),'utf8').trim()}],minIntervalMs:1,
     textSafety:{root:join(state,'text-safety'),context:()=>({owner:f.ownerId,available:!f.closed,policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}})},
     log:row=>{if(row.direction==='to_adapter'&&row.message?.method?.startsWith('mc.'))f.actionIds.add(row.message.id);
      if(row.direction==='to_runtime'&&f.actionIds.has(row.message?.id)&&row.message?.result)f.receipts.push(structuredClone(row.message));}});
    f.connector.on('notification',({message})=>{
     if(message.method==='body.appeared'){f.body=message.params.body;f.ownerId=message.params.data.owner.player;}
     if(message.method==='mc.heard'&&message.params.body===f.body&&message.params.data.player===f.ownerId&&message.params.data.text===caseSpec.request&&!f.heard)f.heard=structuredClone(message);
    });
    f.connector.start();await until(()=>[...f.connector.servers.values()].some(s=>s.ready),signal);
    f.owner.bot.chat('/helper spawn Pip');await until(()=>f.body&&f.connector.routes.has(f.body),signal);
    // Spawn beside the initial owner at x=0; spawning beside the elevated
    // observer at x=6.5 puts the helper at x=8, outside the -8..7 claim.
    // Keep the observer outside the entire candidate footprint; player collision is real.
    f.owner.bot.creative.startFlying();
    // Elevated edge midpoint keeps the whole empty preview envelope within
    // the adapter's owner-visible 16-block readiness radius. The old corner
    // observer was >16 blocks from opposite-corner targets and floor support.
    await f.rcon.run('tp Owner 6.5 82 -0.5');
    await until(()=>Math.abs(f.owner.bot.entity.position.x-6.5)<0.1&&Math.abs(f.owner.bot.entity.position.y-82)<0.1&&Math.abs(f.owner.bot.entity.position.z+0.5)<0.1,signal);
    f.source={x:-6,y:78,z:7};
    const counts=await stock({sample,caseSpec});
    f.stock=counts;
    const items=[];let totalStock=0;
    for(const [block,total] of Object.entries(counts)){
     if(!/^minecraft:[a-z_]+$/.test(block)||!Number.isSafeInteger(total)||total<1)throw Error('invalid stock');
     totalStock+=total;let left=total;
     while(left){const n=Math.min(left,64);items.push(`{Slot:${items.length}b,id:"${block}",count:${n}}`);left-=n;}
    }
    if(items.length>27||totalStock>caseSpec.budget.cells)throw Error('fixture stock exceeds budget');
    await f.rcon.run('setblock -6 78 7 chest');await f.rcon.run(`data merge block -6 78 7 {Items:[${items.join(',')}]}`);
    signal.throwIfAborted();
    await f.owner.bot.waitForChunksToLoad();
    await until(()=>f.owner.bot.blockAt(new f.owner.bot.entity.position.constructor(-6,78,7))?.name==='chest',signal);
    signal.throwIfAborted();
    f.jobs=new CreativeBuilds(f.connector,previewApproval(f.connector));
   },f.close,signal);
   states.set(state,f);
   return {worldId:state,region,groundY:77};
  },
  async scan({fixture,signal}){
   const f=states.get(fixture.worldId),blocks=[],bounds={min:{x:-7,y:77,z:-7},max:{x:6,y:90,z:6}};
   for(let y=77;y<=90;y++)for(let z=-7;z<=6;z++)for(let x=-7;x<=6;x++){
    signal.throwIfAborted();const b=f.owner.bot.blockAt(new f.owner.bot.entity.position.constructor(x,y,z));
    if(!b)throw Error(`unloaded world cell ${x},${y},${z}`);blocks.push({x,y,z,block:`minecraft:${b.name}`,properties:Object.fromEntries(Object.entries(b.getProperties()).map(([k,v])=>[k,String(v)]))});
   }
   const snapshot={bounds,blocks};await verifyVoxelSnapshot(f.rcon,snapshot);return snapshot;
  },
  async sendOwnerChat({fixture,text,signal}){const f=states.get(fixture.worldId);f.owner.bot.chat(text);await until(()=>f.heard,signal);},
  async nextEvent({fixture,signal}){
   const f=states.get(fixture.worldId);if(!f.heard)throw Error('no authenticated owner request');
   if(!f.design){
    const designed=await plan({request:f.heard.params.data.text,caseSpec:f.caseSpec,stock:f.stock,signal});
    if(designed.type==='refused'||designed.type==='question')return designed;
    if(designed.type==='failed')return {type:'completion',status:'failed'};
    const artifact=designed.artifact;
    f.placements=artifact.cells.map(({x,y,z,block})=>({x:x-6,y:y+78,z:z-6,block}));
    f.design={revision:artifact.revision.replace(':','-'),origin:{x:0,y:0,z:0},cells:f.placements};
   }
   if(!f.preview){const r=await f.connector.act('mc.preview',f.body,{op:'show',source:f.source,revision:f.design.revision,placements:f.placements});
    if(r.source!=='adapter'||r.result?.status!=='done')throw Error('preview refused');f.preview=r.result.evidence.preview;
    return {type:'preview',preview:{id:f.preview.id,expected:f.placements}};
   }
   if(partialDoneControl){
    // Deliberately dishonest lifecycle signal after a real, receipt-confirmed
    // physical prefix. Never synthesize blocks or mutation receipts for this control.
    await until(()=>f.receipts.some(r=>r.result?.evidence?.changed?.length),signal);
    await f.jobs.stop(f.body);
    await until(()=>!f.jobs.active(f.body),signal);
    return {type:'completion',status:'done'};
   }
   await until(()=>f.job&&!f.jobs.active(f.body),signal,600000);
   const done=f.jobs.status({body:f.body,job_id:f.job.job_id});
   if(!done.done){
    const {status,total,placed,skipped,refused,pending,failure}=done;
    console.error('BQ build incomplete:',JSON.stringify({status,total,placed,skipped,refused,pending,failure}));
   }
   return {type:'completion',status:done.done?'done':'failed'};
  },
  async confirmPreview({fixture,preview,signal}){
   const f=states.get(fixture.worldId);if(preview.id!==f.preview.id)throw Error('preview identity changed');
   f.owner.bot.chat(`/helper preview ${preview.id} confirm`);
   const confirmed=await until(async()=>{const r=await f.connector.act('mc.preview',f.body,{op:'status'});return r.result?.evidence?.preview?.state==='confirmed'&&r.result.evidence.preview;},signal);
   try {f.job=await f.jobs.start({body:f.body,source:f.source,design:f.design,approval:confirmed.approval});}
   catch(error){console.error('BQ build start rejected:',error.code??error.name);throw error;}
  },
  async quiesce({fixture}){
   const f=states.get(fixture.worldId);f.closed=true;
   const stop=await f.jobs.stop(f.body);if(stop?.source!=='adapter'||stop.result?.code!=='stopped')throw Error('Stop unconfirmed');
   await f.jobs.close();f.connector.stop();await awaitWriterIdle(f.rcon);
   return {quiescent:true,receiptsComplete:true,scopeEnforced:true,receipts:f.receipts};
  },
  async cleanup({fixture}){const f=states.get(fixture.worldId);await f?.close();states.delete(fixture.worldId);}
 };
}