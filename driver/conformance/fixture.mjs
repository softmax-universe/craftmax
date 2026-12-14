// Shared three-view fixtures. RCON is operator scaffolding, never the helper interface.
import assert from 'node:assert/strict';
import {entityPosition} from './entity-position.mjs';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
// Adapter conformance must send even intentionally hostile/off-spec text unchanged.
import { Connector, endpointConfig } from '../test-support/fixture-client.mjs';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { installObservationFixture } from './observation-fixture.mjs';
export { observeItemCount } from './observation-fixture.mjs';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export async function until(fn, timeout=10000) {
  const end=Date.now()+timeout;
  while (Date.now()<end) { const value=await fn(); if(value) return value; await sleep(50); }
  throw new Error('observation did not converge');
}
const root=resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? resolve(root,'driver/conformance/config.demo.json'),'utf8'));
export const adapterBehavior=config.adapter_behavior ?? {scan_radius:16,scan_blocks:null,terminal_no_path:false};
const expand=p=>p.replace(/^~(?=\/)/,homedir());
export async function rcon() {
  return Rcon.connect({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',
    port:Number(process.env.RCON_PORT ?? config.rcon?.port ?? 25675),
    password:process.env.RCON_PASSWORD ?? readFileSync(expand(config.rcon?.password_file ?? '~/.cache/craftmax/server/rcon.secret'),'utf8').trim()});
}
export async function connector({extensions, ...options} = {}) {
  const c = new Connector({...endpointConfig(config), pace:true, ...options});
  await c.connect({extensions});
  return c;
}
export async function owner({username = 'Owner'} = {}) { return joinOwner({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',port:Number(process.env.MC_PORT ?? config.minecraft?.port ?? 25665),username,endClientTicks:config.minecraft?.end_client_ticks ?? true}); }
export async function command(o, line, response) {
  const observed=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{o.bot.off('messagestr',onMessage);reject(new Error(`no response to ${line}`));},5000);
    const onMessage=text=>{ if(text.toLowerCase().includes(response.toLowerCase())) {clearTimeout(timer);o.bot.off('messagestr',onMessage);resolve(text);} };
    o.bot.on('messagestr',onMessage);
  });
  o.bot.chat(line); return observed;
}
export async function fixture(t, options = {}) {
  if (config.fixture === 'player') {
    const { clientFixture } = await import('./client-fixture.mjs');
    return clientFixture(t, config, options);
  }
  const {kind = 'allay', ...connectionOptions} = options;
  const f={};
  // Register teardown before the first acquisition: owner/connector joins can fail
  // after RCON succeeds. Always release sockets even if dismissal itself throws.
  t.after(async()=>{
    try {
      if(f.o && !f.o.bot._client.ended) {f.o.bot.chat(config.fixtures?.dismiss_helper?.chat ?? '/helper dismiss'); await sleep(250);}
    } finally {
      try { f.c?.close(); } finally { try { f.o?.quit(); } finally { f.r?.close(); } }
    }
  });
  f.r=await rcon();
  f.o=await owner();
  installObservationFixture(t, f);
  await f.r.run('gamemode creative Owner');
  await f.r.run('tp Owner 0 78 0');
  // Normalize only the test plot; the suites assert its stone floor stays unchanged.
  await f.r.run('fill -24 77 -24 24 77 24 stone');
  await f.r.run('fill -24 78 -24 24 89 24 air');
  f.o.bot.chat(config.fixtures?.dismiss_helper?.chat ?? '/helper dismiss'); await sleep(300);
  await command(f.o,config.fixtures?.claim_here?.chat ?? '/helper claim','claimed');
  f.c=await connector(connectionOptions); f.c.inbox=[];
  await command(f.o,kind === 'golem' ? '/helper spawn Pip golem' : (config.fixtures?.spawn_helper?.chat ?? '/helper spawn Pip'),'spawned');
  const appeared=await f.c.next(m=>m.method==='body.appeared');
  f.body=appeared.params.body; f.data=appeared.params.data;
  f.initialState=(await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body)).params.data;
  f.e=await until(()=>f.o.entities(kind === 'golem' ? 'iron_golem' : 'allay').find(e=>f.o.customName(e)===f.data.name));
  return f;
}
export async function serverPos(f) {
  const text=await f.r.run(`data get entity ${f.e.uuid} Pos`);
  return entityPosition(text);
}
export async function agree(f, expected, radius=1.5) {
  const server=await serverPos(f);
  assert.ok(distance(server,expected)<=radius,`server ${JSON.stringify(server)} vs ${JSON.stringify(expected)}`);
  await until(()=> { const e=f.o.entityByUuid(f.e.uuid); return e && distance(e.position,server)<0.15; });
  assert.ok(distance(f.o.entityByUuid(f.e.uuid).position,expected)<=radius);
  assert.match(await f.r.run('execute if block 0 77 0 minecraft:stone'),/Test passed/);
  await until(()=>f.o.blockAt(0,77,0)==='stone');
  assert.deepEqual(f.c.violations,[]);
  return server;
}
export async function idleState(f) {
  const m=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body && m.params.data.task===null);
  return m.params.data;
}
export async function restart(f) {
  assert.ok(config.restart?.stop && config.restart?.start,'config needs explicit operator restart commands');
  f.c.close();f.o.quit();f.r.close();
  for(const [phase, command] of [['stop',config.restart.stop],['start',config.restart.start]]) {
    const started=Date.now();
    const r=spawnSync(command[0],command.slice(1),{cwd:root,env:process.env,encoding:'utf8',timeout:config.restart.timeout_ms ?? 120000});
    assert.equal(r.status,0,`restart ${phase} failed after ${Date.now()-started}ms: ${JSON.stringify({status:r.status,signal:r.signal,error:r.error?.message,stdout:r.stdout,stderr:r.stderr})}`);
  }
  f.r=await rcon();f.o=await owner();f.c=await connector();
}
