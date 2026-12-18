// Owned, single-use Paper/Velocity scaffolding. Only product AgentSessions send
// helper actions; RCON prepares terrain and independently reads the result.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {runProductLauncher} from './product-launcher.mjs';
import {once} from 'node:events';
import net from 'node:net';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {command,until,sleep} from '../../driver/conformance/fixture.mjs';
import {fixtureStep} from './product-fixture-control.mjs';
const root=new URL('../../',import.meta.url);
const read=file=>fs.readFileSync(file,'utf8').trim();
// demo/mesh.sh binds base + these offsets on 127.0.0.1.
export const MESH_PORT_OFFSETS=[0,1,10,15,100,101,110,115,200];
// Linux ephemeral ports start at 32768; stay below so runner traffic cannot take a mesh port.
export const MESH_PORT_CEILING=32768,MESH_PORT_START=29665,MESH_PORT_STEP=250,MESH_PORT_FLOOR=20000;
export function canBind(port,host='127.0.0.1'){
 return new Promise(resolve=>{
  const srv=net.createServer();
  srv.once('error',()=>resolve(false));
  srv.listen({port,host,exclusive:true},()=>srv.close(()=>resolve(true)));
 });
}
export async function freeMeshBasePort({bind=canBind}={}){
 const bases=[];
 for(let b=MESH_PORT_START;b+200<MESH_PORT_CEILING;b+=MESH_PORT_STEP)bases.push(b);
 for(let b=MESH_PORT_START-MESH_PORT_STEP;b>=MESH_PORT_FLOOR;b-=MESH_PORT_STEP)bases.push(b);
 for(const base of bases){
  let ok=true;
  for(const o of MESH_PORT_OFFSETS)if(!await bind(base+o)){ok=false;break;}
  if(ok)return String(base);
 }
 throw new Error(`no free contiguous mesh port block below ${MESH_PORT_CEILING}`);
}
export function meshCommand(command,env,{signal,timeout=540000}={}){
 return runProductLauncher('bash',['demo/server.sh',command,'--mesh'],{cwd:root,env,signal,timeout});
}
export async function classifyGol01Owner(rcon,dataClass){
 assert.ok(['minor','adult'].includes(dataClass));
 assert.equal((await rcon.run(`helper class Owner ${dataClass}`)).trim(),`helper: class ${dataClass}`,'online owner classification must be acknowledged');
}
export async function productGol01Fixture(t,{dataClass,cells,signal}){
 assert.ok(['minor','adult'].includes(dataClass));
 assert.equal(process.env.CRAFTMAX_MESH_MANIFEST,undefined,'GOL01 must own fresh servers, not adopt a prepared mesh');
 const state=fs.mkdtempSync(path.join(tmpdir(),'product-gol01-paper-'));
 const env={...process.env,CRAFTMAX_STATE:state,CRAFTMAX_MESH_STATE:state,MESH_BASE_PORT:process.env.BORDER_BASE_PORT??await freeMeshBasePort(),BIND:'127.0.0.1'};
 const f={state,rcons:{},sessions:{},observers:[],side:'a',ownerLines:[],foreign:[]};
 const wait=(start,dispose,own)=>fixtureStep(signal,start,dispose,own);
 const stopTraffic=()=>{for(const s of Object.values(f.sessions))s.close();f.o?.quit();for(const o of f.observers)o.quit();};
 signal.addEventListener('abort',stopTraffic,{once:true});
 t.after(async()=>{
  signal.removeEventListener('abort',stopTraffic);
  stopTraffic();
  for(const s of Object.values(f.sessions))await s.connector.whenClosed({timeoutMs:2000}).catch(()=>{});
  await sleep(100);
  for(const r of Object.values(f.rcons))r.close();
  await meshCommand('down',env,{timeout:100000});
  // Failed attempts retain the complete private world/log/journal for diagnosis.
  if(f.passed)fs.rmSync(state,{recursive:true,force:true});else console.error(`GOL01 private Paper state retained: ${state}`);
 });
 f.terrainFile=path.join(state,'terrain.json');
 fs.writeFileSync(f.terrainFile,JSON.stringify({version:1,fixture:randomUUID(),servers:['demo-a','demo-b'],cells:cells.map(p=>[p.x,p.y,p.z]),poison:false,started:{'demo-a':false,'demo-b':false},ack:{'demo-a':0,'demo-b':0},rows:[]}),{mode:0o600});
 env.CRAFTMAX_FIXTURE_TERRAIN=f.terrainFile;
 await meshCommand('up',env,{signal});signal.throwIfAborted();
 f.cfg=JSON.parse(read(path.join(state,'mesh.json')));
 for(const side of ['a','b']){
  const c=f.cfg[side],server=`demo-${side}`;assert.equal(c.host,'127.0.0.1');
  await wait(()=>Rcon.connect({host:c.host,port:c.rcon,password:read(c.rcon_password_file)}),r=>r.close(),r=>{f.rcons[side]=r;});
  const s=new AgentSession(undefined,10000,{endpoint:{url:`ws://${c.host}:${c.adapter}`,token:read(c.token_file)}});f.sessions[server]=s;
  await wait(()=>s.connect());assert.equal(s.connector.hello.server,server);
  await wait(()=>f.rcons[side].run('gamerule doMobSpawning false'));
  await wait(()=>f.rcons[side].run('forceload add -16 -16 16 16'));
  for(const x of [-8,8])for(const z of [-4,4])await wait(()=>until(async()=>/Test passed/.test(await f.rcons[side].run(`execute if loaded ${x} 79 ${z}`))));
  await f.rcons[side].run('fill -8 77 -4 9 77 7 stone');await f.rcons[side].run('fill -8 78 -8 9 85 7 air');
 }
 await wait(()=>joinOwner({host:f.cfg.proxy.host,port:f.cfg.proxy.port,signal}),o=>o.quit(),o=>{f.o=o;});
 f.o.bot.on('messagestr',line=>f.ownerLines.push(line));
 // Staff classification requires the actual online player, not a name prepared
 // before login. Set each endpoint only while Owner is present there.
 await classifyGol01Owner(f.rcons.a,dataClass);
 await migrateGol01Owner(f,'b',signal);
 await classifyGol01Owner(f.rcons.b,dataClass);
 f.r=f.rcons.b;
 await f.r.run('gamemode creative Owner');await f.r.run('tp Owner 2 78 0');
 await command(f.o,'/helper claim','claimed');await f.r.run('tp Owner 4 78 0');
 await command(f.o,'/helper spawn Pip golem','spawned');
 const s=f.sessions['demo-b'];
 await wait(()=>until(()=>s.helpers.size===1));
 const helper=[...s.helpers.values()][0];f.body=helper.body??helper.id;
 // Read the schema-validated appeared event rather than depending on SDK cache shape.
 const appeared=(await s.events({cursor:0,op:'body.appeared'})).events.at(-1);
 assert.ok(appeared);f.body=appeared.params.body;f.identity=appeared.params.data;
 assert.equal(f.identity.owner.data_class,dataClass);assert.equal(f.identity.capabilities.moves,'walk');assert.equal(f.identity.capabilities.handoff,true);
 await wait(()=>until(()=>f.o.entities('iron_golem').find(e=>f.o.customName(e)===f.identity.name)));
 for(const side of ['a','b']){
  const c=f.cfg[side];
  const o=await wait(()=>joinOwner({host:c.host,port:c.minecraft,username:`GolWitness${side}`,signal}),o=>o.quit());f.observers.push(o);
  o.bot.on('messagestr',line=>f.foreign.push(line));
  await f.rcons[side].run(`gamemode creative GolWitness${side}`);await f.rcons[side].run(`tp GolWitness${side} 5 78 -6`);
 }
 return f;
}
export async function migrateGol01Owner(f,target,signal){
 signal.throwIfAborted();
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(Error('owner transfer deadline')),15000);
 const cancelled=()=>abort.abort(signal.reason);signal.addEventListener('abort',cancelled,{once:true});
 try{
  const ready=once(f.o.bot,'forcedMove',{signal:abort.signal});f.o.bot.chat(`/server ${target}`);await ready;
  if(f.o.bot.supportFeature('sendsPlayerLoadedPacket'))f.o.bot._client.write('player_loaded',{});
  await until(async()=>{signal.throwIfAborted();return /Owner/.test(await f.rcons[target].run('list'));});
 }finally{clearTimeout(timer);signal.removeEventListener('abort',cancelled);abort.abort();}
 const control=new AbortController(),teleportTimer=setTimeout(()=>control.abort(Error('owner teleport deadline')),10000);
 try{await Promise.all([once(f.o.bot,'forcedMove',{signal:control.signal}),f.rcons[target].run(`tp Owner ${target==='b'?'3.0':'-3.0'} 78.0 2.0`)]);}
 finally{clearTimeout(teleportTimer);control.abort();}
 await until(()=>{signal.throwIfAborted();return Math.abs(f.o.bot.entity.position.x-(target==='b'?3:-3))<0.1&&Math.abs(f.o.bot.entity.position.z-2)<0.1;});
 f.side=target;f.r=f.rcons[target];
}
