// Real owned Paper/Velocity/PicoLimbo only; no live model, no connector replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { Connector } from '../src/client.mjs';
import { Rcon } from '../src/rcon.mjs';
import { joinOwner } from '../src/owner.mjs';
import mc from 'minecraft-protocol';
import { once } from 'node:events';
import { until, sleep, command } from './fixture.mjs';
const root=new URL('../../',import.meta.url);
const enabled=process.env.CRAFTMAX_RESTART_DISPOSABLE==='yes';
function launch(env,args,timeout=540000) {
  return new Promise((resolve,reject)=>{
    const p=spawn('bash',['demo/restart-profile.sh',...args],{cwd:root,env});let output='';
    p.stdout.on('data',d=>output+=d);p.stderr.on('data',d=>output+=d);
    const timer=setTimeout(()=>{p.kill('SIGTERM');},timeout);
    p.on('error',reject);p.on('close',(code,signal)=>{clearTimeout(timer);code===0?resolve(output):reject(new Error(`profile ${args}: ${code}/${signal}\n${output}`));});
  });
}
async function owned(t,mode) {
  const state=mkdtempSync(join(tmpdir(),'craftmax-restart-'));
  const env={...process.env,CRAFTMAX_RESTART_STATE:state,CRAFTMAX_RESTART_DISPOSABLE:'yes',BIND:'127.0.0.1',
    RESTART_BASE_PORT:process.env.RESTART_BASE_PORT??'28665',JAVA_TOOL_OPTIONS:'-XX:ActiveProcessorCount=2',PAPER_XMX:'1G'};
  const f={state,env};
  t.after(async()=>{
    f.c?.close();f.r?.close();f.o?.quit();
    await launch(env,['down'],100000);
    console.log(`restart physical artifacts: ${state}`);
  });
  await launch(env,['up',...(mode?[mode]:[])]);
  f.cfg=JSON.parse(readFileSync(join(state,'restart.json'),'utf8'));
  return f;
}
async function attach(f) {
  const s=f.cfg;
  f.r=await Rcon.connect({host:s.host,port:s.rcon,password:readFileSync(s.rcon_password_file,'utf8').trim()});
  f.c=new Connector({url:`ws://${s.host}:${s.adapter}`,token:readFileSync(s.token_file,'utf8').trim(),pace:true});
  await f.c.connect();
}
async function chestCount(f,x) {
  const text=await f.r.run(`data get block ${x} 78 0 Items[{Slot:0b}]`);
  if(/Found no elements|No elements/.test(text))return 0;
  assert.match(text,/minecraft:dirt/);return Number(text.match(/count: (\d+)/)?.[1]);
}
async function held(f) {
  const r=await f.c.act('mc.query',f.body,{what:'inventory'});assert.equal(r.result.status,'done');
  return r.result.evidence.inventory.reduce((n,s)=>{assert.equal(s.item,'minecraft:dirt');return n+s.count;},0);
}
test('unavailable Paper stays parked; failed readiness never rejoins; bounded teardown',
  {skip:!enabled,timeout:240000},async t=>{
    const f=await owned(t,'parking');let ends=0;
    // PicoLimbo deliberately sends no terrain: Mineflayer's terrain-dependent
    // spawn event is not a lobby login criterion. Observe the real play login.
    const parked=mc.createClient({host:'127.0.0.1',port:f.cfg.proxy.port,username:'Owner',version:'1.21.8',auth:'offline'});
    f.o={quit:()=>parked.end()};parked.on('end',()=>ends++);
    await once(parked,'login',{signal:AbortSignal.timeout(15000)});
    await sleep(2500);assert.equal(ends,0);assert.equal(existsSync(f.cfg.ready_file),false);
    await assert.rejects(launch({...f.env,ADAPTER_JAR:join(f.state,'missing.jar')},['restart-paper'],10000),/build the reference adapter/);
    await sleep(2500);assert.equal(ends,0);assert.equal(existsSync(f.cfg.ready_file),false);
  });
test('scripted stock job survives owned Paper restart with stable custody and no duplicate effects',
  {skip:!enabled,timeout:900000},async t=>{
    const f=await owned(t);await attach(f);let ends=0;
    f.o=await joinOwner({port:f.cfg.proxy.port});const client=f.o.bot._client;
    f.o.bot.on('end',()=>ends++);
    await f.r.run('gamemode creative Owner');await f.r.run('tp Owner 0 78 0');
    await f.r.run('fill -24 77 -24 24 77 24 stone');await f.r.run('fill -24 78 -24 24 89 24 air');
    await command(f.o,'/helper claim','claimed');await command(f.o,'/helper spawn Pip','spawned');
    const appeared=await f.c.next(m=>m.method==='body.appeared');f.body=appeared.params.body;
    const identity=appeared.params.data;
    for(const x of [-2,2])await f.r.run(`setblock ${x} 78 0 chest`);
    await f.r.run('data merge block -2 78 0 {Items:[{Slot:0b,id:"minecraft:dirt",count:16}]}');
    // Scripted job checkpoint: a known completed take, then a long movement in
    // flight at restart. Only NEW actions after fresh inventory reconciliation.
    const approach=await f.c.act('mc.goto',f.body,{x:-1,y:78,z:0,r:1});
    assert.equal(approach.result?.status,'done',JSON.stringify(approach));
    const take=await f.c.act('mc.take',f.body,{x:-2,y:78,z:0,item:'minecraft:dirt',count:16});
    assert.equal(take.result.status,'done',JSON.stringify(take));
    assert.equal(await held(f),16);assert.equal(await chestCount(f,-2),0);
    const id='restart-uncertain-movement';
    f.c.ops.set(id,'mc.goto');f.c.sendRaw({jsonrpc:'2.0',id,method:'mc.goto',params:{body:f.body,deadline_s:30,args:{x:22,y:78,z:22,r:1}}});
    await sleep(150);assert.ok(!f.c.inbox.some(m=>m.id===id),'restart while task is in flight');
    f.r.close();const old=f.c;
    await launch(f.env,['restart-paper']);await old.whenClosed({timeoutMs:5000});
    assert.equal(ends,0,'proxy socket remains connected');assert.equal(f.o.bot._client,client);
    await until(async()=>{try {const r=await Rcon.connect({host:f.cfg.host,port:f.cfg.rcon,password:readFileSync(f.cfg.rcon_password_file,'utf8').trim()});
      const text=await r.run('list');r.close();return /Owner/.test(text);}catch{return false;}},30000);
    await attach(f);
    const back=await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
    assert.equal(back.params.data.name,identity.name);
    // Authority epochs are fresh for the new Paper incarnation; stable logical
    // custody is the body ID, owner player, class, settings and delegate roster.
    for (const key of ['player','data_class','away_work','delegates'])
      assert.deepEqual(back.params.data.owner[key],identity.owner[key],key);
    assert.equal(back.params.data.owner.online,true);
    const current=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
    assert.equal(current.params.data.task,null,'restart cancels old movement, never replays');
    assert.equal(await held(f)+await chestCount(f,-2)+await chestCount(f,2),16);
    const returnToStock=await f.c.act('mc.goto',f.body,{x:1,y:78,z:0,r:1});
    assert.equal(returnToStock.result.status,'done',JSON.stringify(returnToStock));
    const store=await f.c.act('mc.store',f.body,{x:2,y:78,z:0,item:'minecraft:dirt',count:await held(f)},{id:'restart-new-store'});
    assert.equal(store.result.status,'done',JSON.stringify(store));
    assert.equal(await chestCount(f,2),16);assert.equal(await chestCount(f,-2),0);assert.equal(await held(f),0);
    assert.match(await f.r.run('execute if entity @e[type=item]'),/Test failed/);
    assert.match(await f.r.run('execute if block 0 77 0 stone'),/Test passed/);
    assert.equal(ends,0);assert.deepEqual(f.c.violations,[]);
    // Independent raw world and action log are retained with the fixture.
    assert.ok(readFileSync(join(f.cfg.state,'paper/plugins/CraftmaxAdapter/actions.jsonl'),'utf8').includes('restart-new-store'));
  });
