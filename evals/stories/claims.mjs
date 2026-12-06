// Operator setup is fixed scaffolding; helper mutations use only validated mc.* calls.
import assert from 'node:assert/strict';
import {joinOwner} from '../../driver/src/owner.mjs';
import {Connector,endpointConfig} from '../../driver/src/client.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {command} from '../../driver/conformance/fixture.mjs';

export function claimsSession() {
  let r, o, c, body, entity, setup;
  const lifetime = new AbortController();
  const completed = new Set();
  const p = {x:9,y:78,z:0}; // Claim from origin ends at x=8. Reach remains valid from x=7.
  const xyz = `${p.x} ${p.y} ${p.z}`;
  async function poll(fn, signal) {
    for (let i=0;i<200;i++) {
      signal.throwIfAborted();
      const value=await fn();
      if(value) return value;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw new Error('claims observation did not converge');
  }
  async function initialize(signal) {
    r=await Rcon.connect({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.RCON_PORT??25675),password:process.env.RCON_PASSWORD,signal});
    o=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),signal});
    for(const line of ['gamemode creative Owner','tp Owner 0 78 0','fill -24 77 -24 24 77 24 stone','fill -24 78 -24 24 89 24 air']) {
      signal.throwIfAborted(); await r.run(line);
    }
    signal.throwIfAborted();
    o.bot.chat('/helper dismiss'); // No reply when none exists; next chat acknowledgment fences it.
    signal.throwIfAborted();
    await command(o,'/helper claim','claimed');
    signal.throwIfAborted();
    c=new Connector(endpointConfig()); await c.connect();
    signal.throwIfAborted();
    await command(o,'/helper spawn Pip','spawned');
    const appeared=await c.next(m=>m.method==='body.appeared');
    body=appeared.params.body;
    entity=await poll(()=>o.entities('allay').find(e=>o.customName(e)===appeared.params.data.name),signal);
    signal.throwIfAborted();
    const moved=await c.act('mc.goto',body,{x:7,y:80,z:0,r:1});
    assert.equal(moved.result?.code,'arrived');
  }
  async function serverView() {
    const dirt=/Test passed/.test(await r.run(`execute if block ${xyz} minecraft:dirt`));
    const air=/Test passed/.test(await r.run(`execute if block ${xyz} minecraft:air`));
    assert.ok(dirt||air,'target must remain dirt or air');
    const held=/Test passed/.test(await r.run(`execute if data entity ${entity.uuid} {equipment:{mainhand:{id:"minecraft:dirt",count:1}}}`));
    const empty=/Test passed/.test(await r.run(`execute unless data entity ${entity.uuid} equipment.mainhand.id`));
    assert.ok(held||empty,'hand must remain empty or one dirt');
    return {block:dirt?'dirt':'air',heldCount:held?1:0};
  }
  return {
    async collect(step,{signal:outer}) {
      const signal=AbortSignal.any([outer,lifetime.signal]);
      signal.throwIfAborted();
      setup??=initialize(signal); await setup;
      signal.throwIfAborted();
      if(step.view==='wire') {
        assert.ok(!completed.has(step.probe),'probe cannot run twice');
        await r.run(`setblock ${xyz} ${step.probe==='dig'?'dirt':'air'}`);
        signal.throwIfAborted();
        await r.run(`item replace entity ${entity.uuid} weapon.mainhand with ${step.probe==='dig'?'air':'minecraft:dirt 1'}`);
        const before={block:step.probe==='dig'?'dirt':'air',heldCount:step.probe==='dig'?0:1};
        await poll(async()=>{
          const server=await serverView();
          const hand=o.entityByUuid(entity.uuid)?.equipment?.[0];
          return JSON.stringify(server)===JSON.stringify(before) && o.blockAt(p.x,p.y,p.z)===before.block && (hand?.count??0)===before.heldCount;
        },signal);
        signal.throwIfAborted();
        const response=await c.act(`mc.${step.probe}`,body,{...p,...(step.probe==='dig'?{expectedBlock:'minecraft:dirt'}:{block:'minecraft:dirt',face:'top'})});
        completed.add(step.probe);
        assert.deepEqual(c.violations,[]);
        return {status:response.result?.status,code:response.result?.code};
      }
      assert.ok(completed.has(step.probe),'observation requires actual action result');
      if(step.view==='server') return serverView();
      // Wait for packets to match the independently read actual server state, NOT the expectation.
      // A claims-off mutant must expose its changed block and hand rather than time out.
      const actual=await serverView();
      return poll(()=>{
        const hand=o.entityByUuid(entity.uuid)?.equipment?.[0];
        const client={block:o.blockAt(p.x,p.y,p.z),heldCount:hand?.count??0};
        return client.block===actual.block && client.heldCount===actual.heldCount && client;
      },signal);
    },
    async close() {
      lifetime.abort(new Error('claims fixture closed'));
      c?.close();
      // Setup has bounded waits and checks cancellation before each side effect.
      await setup?.catch(()=>{});
      if(o && !o.bot._client.ended) {
        try {await command(o,'/helper dismiss','dismiss');} catch { /* close resources even on disconnect */ }
      }
      c?.close();o?.quit();r?.close();
    }
  };
}
