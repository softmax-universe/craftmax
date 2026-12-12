#!/usr/bin/env node
// Real disposable Fabric + ViaProxy + Command Deck. No browser or model service.
import assert from 'node:assert/strict';
import {command as runCommand} from './verify-command.mjs';
import {cleanupStack} from './verify-cleanup.mjs';
import {createHmac} from 'node:crypto';
import {readFileSync,rmSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import net from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {checkDeck,checkOwnerReceipt,checkGaze,checkHeard,checkFill,distance} from './verify-live-loop-checks.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
if(process.argv.includes('--help')) {
  console.log('Usage: AIDE2_HARNESS_V4=/path/to/aide-harness-v4 node demo/verify-live-loop.mjs\nRequires Node >=24.12, installed driver/connector/minds dependencies and Fabric jars.\nCreates and stops a fresh private loopback fixture; never uses an installed world.');
} else {
  main().catch(e=>{console.error(`[verify] FAIL: ${e.message}`);process.exit(1);});
}
const command=(file,args,env,options={})=>runCommand(file,args,env,{cwd:root,...options,ownGroup:false});
async function freePort() {
  const s=net.createServer();await new Promise((yes,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',yes);});
  const port=s.address().port;await new Promise(yes=>s.close(yes));return port;
}
async function main() {
  const [major,minor]=process.versions.node.split('.').map(Number);
  assert(major>24 || major===24 && minor>=12,'Node >=24.12 is required by the real v4 Controller');
  const harness=process.env.AIDE2_HARNESS_V4;
  assert(harness,'AIDE2_HARNESS_V4 must point to an installed aide-harness-v4 checkout');
  // Resolve dependencies before starting any process.
  const [{joinOwner},{Rcon},{launch},{workspace}]=await Promise.all([
    import('../driver/src/owner.mjs'),import('../driver/src/rcon.mjs'),
    import('../examples/aide-command-deck/run-v4.mjs'),
    import(pathToFileURL(join(resolve(harness),'controller/test/workspace.mjs'))),
  ]);
  const state=process.env.CRAFTMAX_STATE;
  assert(state,'supervisor must supply owned CRAFTMAX_STATE');
  // The real router asks for worker status even without a model. Supply only
  // that status protocol fixture; do not fabricate chat admission or actions.
  const directory=workspace(['message-router'],{worker:{entrypoint:'busy.mjs',mode:'daemon',
    publishes:[],subscribes:['chat.state.get']}});
  const text=`Pip, live-loop ${Date.now()}`;
  const env={...process.env,CRAFTMAX_STATE:state,CRAFTMAX_FABRIC_PROFILE:'creative-sandbox'};
  const ports=new Set();
  for(const name of ['MC_PORT','FABRIC_MC_PORT','ADAPTER_PORT','RCON_PORT']) {
    let port;do{port=await freePort();}while(ports.has(port));ports.add(port);env[name]=String(port);
  }
  let deck,rcon,owner,started=false,stopping=false,verified=false;
  const abort=new AbortController();
  const signal=()=>abort.abort(Error('verification interrupted'));
  process.on('SIGTERM',signal);process.on('SIGINT',signal);
  const until=async(label,fn,ms=20000)=>{
    const end=Date.now()+ms;let last;
    while(Date.now()<end) {
      abort.signal.throwIfAborted();
      // Only observations may converge. Mutating actions are submitted once.
      const result=await fn();if(result)return result;
      if(owner?.lastError)throw owner.lastError;
      await sleep(100);last=label;
    }
    throw Error(`timed out waiting for ${typeof label==='function'?label():last??label}`);
  };
  const logout=async()=>{
    if(!owner)return;
    const current=owner;owner=undefined;
    if(!current.bot._client.ended) {
      const ended=new Promise(yes=>current.bot.once('end',yes));current.quit();
      await Promise.race([ended,sleep(5000).then(()=>{throw Error('owner disconnect timed out');})]);
    }
  };
  try {
    started=true;await command(join(root,'demo/fabric-server.sh'),['up'],env,{signal:abort.signal});
    rcon=await Rcon.connect({host:'127.0.0.1',port:Number(env.RCON_PORT),password:readFileSync(join(state,'rcon.secret'),'utf8').trim()});
    const username='LoopOwner';
    let actionBars=[];
    const login=async()=>{
      owner=await joinOwner({port:Number(env.MC_PORT),username,endClientTicks:true,signal:abort.signal});
      actionBars=[];
      // Mineflayer's actionBar event covers systemChat overlays, not the native
      // action_bar packet Fabric sends. Observe the actual decoded wire text.
      owner.bot._client.on('action_bar',packet=>actionBars.push(packet.text));
      return owner;
    };
    await login();
    for(const cmd of [`op ${username}`,`helper class ${username} adult`,`gamemode creative ${username}`,
      'fill -30 77 -30 30 77 30 stone','fill -30 78 -30 30 85 30 air',`tp ${username} 0.5 78 0.5`,
      'forceload add -32 -32 32 32','setworldspawn 0 78 0','setblock 0 79 22 stone','time set day','weather clear'])await rcon.run(cmd);
    await until('owner scene',()=>Math.abs(owner.bot.entity.position.y-78)<0.2);
    owner.bot.chat('/helper spawn Pip');
    const config=join(state,'fabric/config/craftmax');
    const helper=await until('persisted Pip',()=>{
      try{return Object.values(JSON.parse(readFileSync(join(config,'state.json'),'utf8')).helpers??{}).find(h=>h.name==='Pip');}catch{return false;}
    });
    // Place the fixture before HUD/presence acquires its cosmetic pose anchor.
    // Teleporting an actively posed body is intentionally undone by that pose.
    assert.match(await rcon.run(`tp ${helper.entity} -24.5 79 0.5`),/Teleported/);
    await until('initial distant helper',()=>{
      const e=owner.entityByUuid(helper.entity);
      return e && distance(e.position,owner.bot.entity.position)>20;
    });
    const body=helper.id;
    const ownerId='p_'+createHmac('sha256',readFileSync(join(config,'player-key'))).update(helper.owner).digest('hex').slice(0,32);
    await logout();
    deck=await launch({AIDE2_HARNESS_V4:resolve(harness),AIDE_WORKSPACE:directory,
      CRAFTMAX_BODY:body,CRAFTMAX_OWNER:ownerId,ADAPTER_TOKEN_FILE:join(state,'adapter.token'),
      ADAPTER_URL:`ws://127.0.0.1:${env.ADAPTER_PORT}`,COMMAND_DECK_PORT:process.env.COMMAND_DECK_PORT??'25800',
      MC_HOST:'127.0.0.1',RCON_PORT:env.RCON_PORT,RCON_PASSWORD:readFileSync(join(state,'rcon.secret'),'utf8').trim()});
    const get=path=>fetch(deck.origin+path,{signal:AbortSignal.timeout(5000)}).then(async r=>{assert.equal(r.status,200);return r.json();});
    const post=async(path,value,status=200)=>{
      const r=await fetch(deck.origin+path,{method:'POST',headers:{origin:deck.origin,'content-type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(5000)});
      assert.equal(r.status,status,`${path}: ${await r.clone().text()}`);return r.json();
    };
    const view=()=>get('/api/overview');
    let presenceView;
    const presence=async online=>until(()=>`owner.online=${online} (last state: ${JSON.stringify({status:presenceView?.status,state:presenceView?.state,bodies:presenceView?.bodies})})`,async()=>{
      const v=await view();presenceView=v;
      if(v.errors.length)throw Error(`Deck errors: ${JSON.stringify(v.errors)}`);
      return v.status.connected && v.state?.data?.owner?.online===online && v;
    });
    const ticks=async online=>{
      let previous=-1;
      for(let i=0;i<3;i++) {
        await sleep(1100);const v=await presence(online);
        previous=checkDeck(v,{body,owner:ownerId,online,previous});
        // Unique labels defeat HUD deduplication and bind each completed sync
        // to this request. Online, also require delivery on the owner's wire.
        const marker=`verify-${online?'on':'off'}-${Date.now()}-${i}`;
        await post('/api/voice/hud',{state:'partial',text:marker,turn:marker});
        await until('Deck HUD sync acknowledgment',async()=> (await view()).status.hud?.includes(marker));
        if(online)await until('Deck HUD native ActionBar delivery',()=>actionBars.some(text=>JSON.stringify(text).includes(marker)));
        assert.equal((await view()).errors.length,0,'HUD errors');
      }
    };
    await presence(false);
    deck.bridge.connector.on('status',({state})=>{
      if(!stopping && state!=='ready')abort.abort(Error(`adapter continuity lost: ${state}`));
    });
    await ticks(false);
    console.log('[verify] offline: connected, creative-sandbox, hud_errors=0, three ticks');
    await login();await presence(true);
    const target={x:0,y:79,z:22,block:'minecraft:stone'};
    const gaze=async()=>{
      await rcon.run(`tp ${username} 0.5 78 0.5`);
      await until('owner teleport',()=>distance(owner.bot.entity.position,{x:0.5,y:78,z:0.5})<0.2);
      const V=owner.bot.entity.position.constructor;
      const notBefore=Date.now();await owner.bot.lookAt(new V(.5,79.5,22.5),true);await sleep(300);
      const server=deck.bridge.connector.servers.get('paper');await sleep(Math.max(server.connectionGap,server.bodyGap)+30);
      const receipt=await deck.bridge.connector.act('mc.query',body,{what:'owner'},{deadline_s:10});
      checkOwnerReceipt(receipt,{target,notBefore});
      const v=await until('Deck long-range gaze',async()=>{
        const v=await view();const s=v.state?.data?.owner?.snapshot;
        return s?.captured_at>=notBefore && s?.looking_at?.z===target.z && v;
      });
      checkDeck(v,{body,owner:ownerId,online:true});
      checkGaze(v.state.data.owner.snapshot,{target,notBefore});
    };
    await gaze();await post('/api/voice/prewarm',{},202);await ticks(true);
    assert.equal((await rcon.run(`helper hud ${body} Live-loop verified`)).trim(),'helper: HUD updated');
    await until('direct RCON native ActionBar delivery',()=>actionBars.some(text=>JSON.stringify(text).includes('Live-loop verified')));
    console.log('[verify] online: native >6-block gaze, prewarm 202, HUD round-trip');
    // Move the helper, not the owner: keep the same independently checked gaze.
    // Reconnect can replace the native entity while retaining helper identity.
    const liveHelper=await until('current native helper',()=>{
      const h=JSON.parse(readFileSync(join(config,'state.json'),'utf8')).helpers[body];
      assert.equal(h.owner,helper.owner);
      return owner.entityByUuid(h.entity)&&h;
    });
    let helperPosition;
    try {
      helperPosition=await until('observed distant helper',()=>{
        const e=owner.entityByUuid(liveHelper.entity);
        return e && distance(e.position,owner.bot.entity.position)>20 && {...e.position};
      });
    } catch(error) {
      console.error('[verify] distant helper diagnostics',JSON.stringify({
        expected:liveHelper.entity,
        persisted:JSON.parse(readFileSync(join(config,'state.json'),'utf8')).helpers[body]?.entity,
        client:owner.entityByUuid(liveHelper.entity)?.position,
        owner:owner.bot.entity.position,
        server:await rcon.run(`data get entity ${liveHelper.entity} Pos`),
      }));
      throw error;
    }
    const heard=[];const listener=({message})=>{if(message.method==='mc.heard')heard.push(message);};
    deck.bridge.connector.on('notification',listener);
    owner.bot.chat(text);
    const raw=await until('distant raw chat',()=>heard.find(m=>m.params?.data?.text===text));
    checkHeard(raw,{body,owner:ownerId,text,helperPos:helperPosition});
    const history=await until('chat router admission',async()=>{const h=await get('/api/history');return h.messages?.some(m=>m.text===text)&&h;});
    assert.equal(history.thread,deck.bridge.thread);deck.bridge.connector.off('notification',listener);
    const cells=[{x:8,y:78,z:0},{x:9,y:78,z:0}];
    assert(cells.every(p=>distance(p,helperPosition)>5));
    const server=deck.bridge.connector.servers.get('paper');await sleep(Math.max(server.connectionGap,server.bodyGap)+30);
    const receipt=await deck.bridge.connector.act('mc.fill_area',body,{...cells[0],x2:9,y2:78,z2:0,block:'minecraft:dirt'},{deadline_s:20});
    checkFill(receipt,{cells,block:'minecraft:dirt'});
    await until('independent client fill blocks',()=>cells.every(p=>owner.blockAt(p.x,p.y,p.z)==='dirt'));
    console.log('[verify] distant Pip chat admitted; creative fill >5 blocks confirmed');
    await logout();await presence(false);await ticks(false);
    await login();await presence(true);await gaze();
    assert.equal((await view()).errors.length,0);
    verified=true;
    console.log('[verify] disconnect/reconnect: owner online and long-range gaze resumed, hud_errors=0');
  } catch(error) {
    console.error(`[verify] failed stage: ${error.stack}`);
    throw error;
  } finally {
    stopping=true;
    // Teardown deliberately does not inherit the already-aborted work signal.
    const failures=await cleanupStack([
      {name:'Deck',run:()=>deck?.close()},
      {name:'owner',run:logout},
      {name:'RCON',run:()=>rcon?.close()},
      {name:'fixture',deadline:125000,run:()=>started&&command(join(root,'demo/fabric-server.sh'),['down'],env,{timeout:120000})},
    ]);
    process.off('SIGTERM',signal);process.off('SIGINT',signal);
    if(verified && !failures.length)rmSync(directory,{recursive:true,force:true});
    else console.log(`[verify] private controller diagnostics: ${directory}`);
    // Keep private logs on failure for diagnosis, never print credentials.
    console.log(`[verify] fixture logs: ${state}`);
    if(failures.length)throw new AggregateError(failures,'owned stack teardown failed');
  }
  assert(stopping);console.log('[verify] PASS: complete live loop and owned teardown');
}
