// Owned, single-use Paper/Velocity scaffolding. Only product AgentSessions send
// helper actions; RCON prepares terrain and independently reads the result.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {command,until,sleep} from '../../driver/conformance/fixture.mjs';
import {fixtureStep} from './product-fixture-control.mjs';
const root=new URL('../../',import.meta.url);
const read=file=>fs.readFileSync(file,'utf8').trim();
export function meshCommand(command,env,{signal,timeout=540000}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn('bash',['demo/server.sh',command,'--mesh'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  let output='',failure;
  const collect=data=>{output+=data.toString();if(output.length>1024*1024){failure??=Error('mesh launcher output budget');child.kill('SIGTERM');}};
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  const abort=()=>{failure??=signal.reason??Error('mesh launch aborted');child.kill('SIGTERM');};
  const timer=setTimeout(()=>{failure??=Error('mesh launcher deadline');child.kill('SIGTERM');},timeout);
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  child.once('error',e=>{failure??=e;});
  child.once('close',code=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(failure||code!==0)reject(failure??Error(`mesh ${command}: ${code}\n${output}`));else resolve(output);});
 });
}
export async function productGol01Fixture(t,{dataClass,cells,signal}){
 assert.ok(['minor','adult'].includes(dataClass));
 assert.equal(process.env.CRAFTMAX_MESH_MANIFEST,undefined,'GOL01 must own fresh servers, not adopt a prepared mesh');
 const state=fs.mkdtempSync(path.join(tmpdir(),'product-gol01-paper-'));
 const env={...process.env,CRAFTMAX_STATE:state,CRAFTMAX_MESH_STATE:state,MESH_BASE_PORT:process.env.BORDER_BASE_PORT??'49665',BIND:'127.0.0.1'};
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
  await f.rcons[side].run(`helper class Owner ${dataClass}`);
 }
 await wait(()=>joinOwner({host:f.cfg.proxy.host,port:f.cfg.proxy.port,signal}),o=>o.quit(),o=>{f.o=o;});
 f.o.bot.on('messagestr',line=>f.ownerLines.push(line));
 await migrateGol01Owner(f,'b',signal);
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
