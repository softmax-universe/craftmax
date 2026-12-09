// Owned disposable Paper + host-owned fresh AIDE 2 workspace. No live-world endpoints accepted.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createServer, createConnection } from 'node:net';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { commandRunner } from '../../examples/aide-fast-loop/processes.mjs';
import { cells, sleep, until, clearInFlight, blockDiff, hudCompleted, movedCloser } from './evidence.mjs';
import { commandDeck } from './deck.mjs';
import { observeConnector } from './observe.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));

export async function loadHost() {
  if(!process.env.PIP_AIDE_HOST_MODULE) throw Error('Set PIP_AIDE_HOST_MODULE to an absolute trusted module exporting provision({directory, signal}); see evals/pip-e2e/README.md. No live AIDE workspace is configured.');
  const path=resolve(process.env.PIP_AIDE_HOST_MODULE);
  if(path!==process.env.PIP_AIDE_HOST_MODULE) throw Error('PIP_AIDE_HOST_MODULE must be absolute');
  const host=await import(pathToFileURL(path));
  if(typeof host.provision!=='function') throw Error('Host module must export provision');
  return host;
}
async function ports(env) {
  const servers=[];
  try {
    for(const name of ['MC_PORT','RCON_PORT','ADAPTER_PORT']) {
      const s=createServer(); servers.push(s); s.listen(0,'127.0.0.1'); await once(s,'listening'); env[name]=String(s.address().port);
    }
  } finally { await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve)))); }
}
async function closed(port) {
  return new Promise(resolve=>{
    const socket=createConnection({host:'127.0.0.1',port:Number(port)});
    const done=value=>{socket.destroy(); resolve(value);};
    socket.once('connect',()=>done(false)); socket.once('error',e=>done(e.code==='ECONNREFUSED')); socket.setTimeout(2000,()=>done(false));
  });
}
export async function stopLiveWriter({cancel,stop,settle}) {
  try { await cancel(); }
  finally { stop(); await settle(); }
}
// Paper status runs on the server thread after Endpoint close has cancelled its tasks.
// Unlike a fixed sleep, this witnesses the actual adapter writer being gone.
export async function awaitWriterIdle(rcon,timeoutMs=10000) {
  await until(async()=> /\bhelper: connected=false helpers=1 tasks=0 tickets=\d+\b/.test(await rcon.run('helper status')),timeoutMs);
}
export async function verifyVoxelDiff(rcon,diff) {
  const commands=diff.map(p=>{
    if(!['x','y','z'].every(k=>Number.isSafeInteger(p[k])) || !/^minecraft:[a-z0-9_]+$/.test(p.after)) throw Error('Invalid voxel predicate');
    const properties=p.afterProperties;
    if(!properties || typeof properties!=='object' || Array.isArray(properties)) throw Error('Missing voxel properties');
    const states=Object.entries(properties).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>{
      if(!/^[a-z][a-z0-9_]*$/.test(key) || !['string','number','boolean'].includes(typeof value) || !/^[a-z0-9_]+$/.test(String(value))) throw Error('Invalid voxel property');
      return `${key}=${value}`;
    });
    return `execute if block ${p.x} ${p.y} ${p.z} ${p.after}${states.length?'['+states.join(',')+']':''}`;
  });
  for(const command of commands) if(!/Test passed/.test(await rcon.run(command))) throw Error('RCON voxel mismatch');
  return diff.length;
}
export async function verifyVoxelSnapshot(rcon,snapshot) {
  // Validate complete coverage and corroborate unchanged cells too: a delayed
  // client update must never hide a server-side change omitted from its diff.
  blockDiff(snapshot,snapshot);
  return verifyVoxelDiff(rcon,snapshot.blocks.map(p=>({...p,after:p.block,afterProperties:p.properties})));
}
export async function openLiveSession(definition,arena,signal,{host}) {
  if(process.env.EULA!=='TRUE') throw Error('Set EULA=TRUE for the owned disposable Paper server');
  const state=mkdtempSync(join(tmpdir(),'pip-e2e-'));
  const env={...process.env,CRAFTMAX_STATE:state,BIND:'127.0.0.1',SERVER_NAME:'pip-e2e',CRAFTMAX_TRANSPORT:'ws',ADAPTER_AUTH:'token',
    CRAFTMAX_MAX_HELPERS_PER_OWNER:'1',CRAFTMAX_MESH_REGISTRY:'',CRAFTMAX_MESH_SIDE:'',CRAFTMAX_MESH_PEER:'',CRAFTMAX_FIXTURE_TERRAIN:'',
    CRAFTMAX_PLAYER_KEY:'',CRAFTMAX_CLEAR_AREA:'true',CRAFTMAX_FILL_AREA:'true',CRAFTMAX_BLUEPRINT:'true'};
  for(const name of ['COLLECT','TORCH','HARVEST','TILL_SOW','EXPLORE']) env[`CRAFTMAX_${name}`]='false';
  await ports(env);
  const commands=commandRunner({cwd:root,env});
  let started=false,workspace,owner,rcon,bridge,connector,monitoring=false,quiesced=false;
  const trace=[];
  const add=(type,data={})=>{if(monitoring)trace.push({type,at:performance.now(),...data});};
  const close=async()=>{
    monitoring=false; bridge?.stop(); connector?.stop(); owner?.quit(); rcon?.close();
    let failure;
    try { await workspace?.close(); } catch(e) {failure=e;}
    if(started) {
      let stopped=false;
      for(let attempt=0;attempt<2&&!stopped;attempt++) {
        try { await commands.run('bash',['demo/server.sh','down'],{cleanup:true}); stopped=(await Promise.all(['MC_PORT','RCON_PORT','ADAPTER_PORT'].map(k=>closed(env[k])))).every(Boolean); } catch { /* retry teardown only, never an action */ }
      }
      if(!stopped)failure=Error('Owned Paper cleanup failed');
    }
    commands.dispose();
    if(failure)throw failure;
  };
  try {
    signal?.throwIfAborted();
    // Host provisioning is deliberately not inferred from an existing personal workspace.
    workspace=await host.provision({directory:join(state,'aide'),signal,scenario:definition.id});
    if(!workspace || typeof workspace.close!=='function' || !workspace.platformURL || !workspace.workspaceId || !workspace.tokenFile) throw Error('Invalid owned AIDE workspace descriptor');
    env.JAVA_HOME=execFileSync('bash',['demo/jdk.sh','home'],{cwd:root,env,encoding:'utf8',timeout:180000}).trim();
    env.JAVA=join(env.JAVA_HOME,'bin/java'); delete env.PAPER_JAR;
    await commands.run('bash',['-c','cd adapter && ./gradlew --no-daemon jar -x test']);
    env.ADAPTER_JAR=join(root,'adapter/build/libs/craftmax-adapter.jar');
    started=true; await commands.run('bash',['demo/server.sh','up']);
    const [{Connector},{Aide2Bridge},{joinOwner},{Rcon}]=await Promise.all([
      import('../../connector/index.mjs'),import('../../connector/aide2.mjs'),import('../../driver/src/owner.mjs'),import('../../driver/src/rcon.mjs')]);
    rcon=await Rcon.connect({port:Number(env.RCON_PORT),password:readFileSync(join(state,'rcon.secret'),'utf8').trim(),signal});
    owner=await joinOwner({port:Number(env.MC_PORT),signal});
    owner.bot.on('end',()=>add('disconnect',{source:'owner'}));
    owner.bot.on('messagestr',text=>add('in_game_chat',{text}));
    const messages=[]; owner.bot.on('messagestr',text=>messages.push(text));
    await rcon.run('gamemode creative Owner'); await rcon.run('gamerule doMobSpawning false');
    await rcon.run('tp Owner 0 78 0');
    await until(()=>Math.abs(owner.bot.entity.position.y-78)<0.1,10000,signal);
    owner.bot.chat('/helper claim'); await until(()=>messages.some(x=>/claimed/i.test(x)),10000,signal);
    connector=new Connector({servers:[{id:'pip-e2e',url:`ws://127.0.0.1:${env.ADAPTER_PORT}`,token:readFileSync(join(state,'adapter.token'),'utf8').trim()}],
      textSafety:{root:join(state,'text-safety'),context:body=>{
        const metadata=bridge?.bodies.get(body), current=bridge?.states.get(body);
        return {owner:metadata?.owner?.player,available:current?.data?.owner?.online===true,
          policy:{data_class:'minor',owner_online:current?.data?.owner?.online===true,reply_allowed:true,reply_chars:{minor:120,adult:300}}};
      }},
      log:row=>{ const m=row.message;
        if(m?.method?.startsWith('mc.'))add('action_request',{id:m.id,method:m.method,params:m.params});
        else if(m && !m.method && (m.result || m.error))add('action_receipt',{id:m.id,source:'adapter',result:m.result,error:m.error});
      }});
    observeConnector(connector,add);
    bridge=new Aide2Bridge({connector,platformURL:workspace.platformURL,workspaceId:workspace.workspaceId,
      token:readFileSync(workspace.tokenFile,'utf8').trim()});
    bridge.start();
    await until(()=>bridge.ready,30000,signal);
    owner.bot.chat('/helper spawn Pip');
    await until(()=>bridge.bodies.size===1&&bridge.ready&&!bridge.registering,15000,signal);
    const body=[...bridge.bodies.values()][0];
    bridge.chatBody=body.body; bridge.chatOwner=body.owner.player;
    const deck=commandDeck(bridge,{add,signal});
    const request=(method,params)=>deck.request(method,params);
    let lastPrompt=0;
    return {trace,
      async reset(){
        const {min,max,groundY}=arena;
        await rcon.run(`fill ${min.x} ${groundY} ${min.z} ${max.x} ${groundY} ${max.z} stone`);
        await rcon.run(`fill ${min.x} ${groundY+1} ${min.z} ${max.x} ${max.y} ${max.z} air`);
        if(definition.seedBuildings){await rcon.run('fill 1 78 1 3 80 3 oak_planks hollow'); await rcon.run('fill -4 78 -4 -2 80 -2 stone_bricks hollow');}
        await sleep(500);
      },
      async snapshot(){
        const blocks=cells(arena).map(p=>{
          const v=new owner.bot.entity.position.constructor(p.x,p.y,p.z); const block=owner.bot.blockAt(v);
          if(!block)throw Error('Unloaded voxel; no air inference');
          return {...p,block:`minecraft:${block.name}`,properties:block.getProperties()};
        });
        const snapshot={bounds:structuredClone(arena),blocks};
        const verifiedCells=await verifyVoxelSnapshot(rcon,snapshot);
        trace.push({type:'snapshot_verification',at:performance.now(),source:'RCON',phase:quiesced?'final':'baseline',verifiedCells});
        return snapshot;
      },
      async send(text){
        if(!monitoring){monitoring=true;add('body_identity',{body:body.body,owner:body.owner.player});}
        lastPrompt=performance.now();add('prompt_sent',{text});await request('chat.send',{text});
      },
      async moveOwner(p){
        const initial=bridge.states.get(body.body)?.data?.pos;
        if(!initial)throw Error('Missing physical follow baseline');
        const distance=Math.hypot(initial.x-p.x,initial.y-p.y,initial.z-p.z);
        await rcon.run(`tp Owner ${p.x} ${p.y} ${p.z}`);
        await until(()=>owner.bot.entity.position.distanceTo(p)<0.2,10000,signal);
        const at=performance.now();add('owner_moved',{position:p,initialHelperPosition:initial});
        // A conversational start ACK/idle may precede physical follow motion.
        await until(()=>movedCloser(trace,body.body,p,distance,at),definition.timeoutMs,signal);
        add('follow_motion_observed',{body:body.body});
      },
      async awaitClearInFlight(timeoutMs,waitSignal){
        let witness;
        await until(()=>{
          witness=clearInFlight(trace,bridge.states.get(body.body)?.data,body.body);
          return witness&&cells(arena).some(p=>p.y>arena.groundY&&owner.blockAt(p.x,p.y,p.z)!=='air');
        },timeoutMs,waitSignal);
        add('pivot_clear_in_flight',{requestId:witness.id,method:witness.method,body:body.body});
      },
      async wait(timeoutMs,waitSignal){
        await until(()=>{
          if(!deck.healthy())throw Error('AIDE disconnected');
          return hudCompleted(trace,lastPrompt);
        },timeoutMs,waitSignal);
        if(trace.some(e=>e.type==='hud'&&e.error))throw Error('AIDE reported task error');
      },
      async quiesce(){
        await stopLiveWriter({cancel:()=>request('chat.cancel',{}),
          stop:()=>{deck.teardown();bridge.stop();}, // suppress deliberate socket loss, not receipts/state
          settle:async()=>{await awaitWriterIdle(rcon);await sleep(500);quiesced=true;monitoring=false;}});
      },
      async verify(diff){
        if(!quiesced)throw Error('Snapshot writer still active');
        const verifiedCells=await verifyVoxelDiff(rcon,diff);
        trace.push({type:'voxel_verification',at:performance.now(),source:'RCON',verifiedCells});
      },
      async usage(){return typeof workspace.usage==='function'?await workspace.usage():null;},
      close};
  } catch(error) { try{await close();}catch{throw Error('Setup and owned cleanup failed');}throw error; }
}
