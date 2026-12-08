// Run only on an explicitly owned disposable Paper instance. This is physical
// source proof, NOT the unfinished six-Coglet launcher acceptance test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,sleep,rcon} from '../../../driver/conformance/fixture.mjs';
import {buildVillage} from '../../../packs/demo-town/build-village.mjs';
import {Connector,endpointConfig} from '../../../driver/src/client.mjs';
import {PaperObservations,parsePaperObservation} from './paper-observations.mjs';

test('owned Paper staff source reads current body/world/presence, click privacy, movement and removal',
  {skip:process.env.CRAFTMAX_COGLET_PAPER!=='1',timeout:120000},async t=>{
    const f=await fixture(t);const roster=await buildVillage(f.r);
    const tavi=roster.villagers[0];
    await f.r.run(`tp Owner ${tavi.x+1} 78 ${tavi.z}`);await sleep(250);
    f.c.close();await f.c.whenClosed();
    const c=new Connector({...endpointConfig(),pace:true});t.after(()=>c.close());await c.connect();
    let sent,directRaw;
    await until(async()=>{
      sent=performance.now();directRaw=await f.r.run(`cmvillager observe ${tavi.id}`);
      return directRaw.startsWith('villager-observation: {');
    });
    const direct=parsePaperObservation(directRaw,tavi.id,sent);
    assert.equal(direct.session,c.hello.session,'staff sample must match action-session nonce');
    const source=new PaperObservations({rcon:await rcon(),bodies:roster.villagers.map(v=>v.id)});
    t.after(()=>source.close());let lost=false;
    const detach=source.attach(c,()=>{lost=true;c.close();});t.after(detach);
    await until(()=>source.snapshot(tavi.id));
    const first=source.snapshot(tavi.id);
    assert.ok(first.players.length>0);assert.ok(first.players.every(p=>p.data_class==='minor'));
    assert.ok(Math.abs(first.location.pos.x-tavi.x)<1);assert.equal(first.click,null);
    const entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Tavi'));
    await f.o.bot.activateEntity(f.o.entityByUuid(entity.uuid));
    await until(()=>source.snapshot(tavi.id)?.click);
    assert.equal(source.snapshot(tavi.id).click.player,first.players[0].id);
    for(const v of roster.villagers.slice(1))assert.equal(source.snapshot(v.id)?.click??null,null);
    // Staff scaffolding moves the actual entity, not an intended move snapshot.
    await f.r.run(`tp ${entity.uuid} -11.0 78.0 0.0`);
    await until(()=>Math.abs(source.snapshot(tavi.id)?.location.pos.x+11)<0.2);
    assert.equal(source.snapshot(tavi.id).generation,first.generation);
    const send=performance.now();const raw=await f.r.run(`cmvillager observe ${tavi.id}`);
    assert.equal(parsePaperObservation(raw,tavi.id,send).snapshot.generation,first.generation);
    await f.r.run('cmvillager clear');await until(()=>lost);
    assert.equal(c.closing,true);assert.equal(source.snapshot(tavi.id),null);
    assert.deepEqual(c.violations,[]);
    console.log('Physical source PASS: current UUID/world/positions/minor presence, private click, actual teleport, terminal body removal.');
  });
