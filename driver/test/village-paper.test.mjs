import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture,until,sleep} from '../conformance/fixture.mjs';
import {buildVillage} from '../../packs/demo-town/build-village.mjs';
import {createVillageSession} from '../../examples/demo-village.mjs';
import {endpointConfig} from '../src/client.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {dialogue} from '../../minds/village-director/dialogue.js';
import {queryOnlinePlayers} from '../../examples/village-presence.mjs';

test('owned Paper: five routines, recorded mob conversation, actual player click and addressed chat',
  {skip:process.env.CRAFTMAX_VILLAGE_PAPER!=='1',timeout:120_000},async t=>{
    const f=await fixture(t); const roster=await buildVillage(f.r);
    await f.r.run('tp Owner 5 78 4');await sleep(250);
    f.c.close();
    const root=mkdtempSync(join(tmpdir(),'paper-village-'));let time=0;
    const host=createVillageSession({roster,root:join(root,'ledger'),now:()=>time,endpoint:endpointConfig(),
      port:createModelPort({backend:recordedBackend({directory:new URL('../../minds/village-director/recordings/',import.meta.url)})})});
    t.after(()=>{host.close();rmSync(root,{recursive:true,force:true});});
    const chat=[];f.o.bot.on('messagestr',text=>{if(/^\[AI\] (Tavi|Mira|Ada|Cora|Oren):/.test(text))chat.push(text);});
    await host.start();time=60_000;
    host.director.setOnlinePlayers(await queryOnlinePlayers());
    host.director.tick();await host.director.idle();
    for(const v of host.director.villagers)assert.equal(v.route,1,`${v.name} reached the next landmark`);
    // Fake scheduler time does not advance Paper's independent rolling budgets.
    for(let i=0;i<4;i++) {await sleep(1100);host.director.setOnlinePlayers(await queryOnlinePlayers());host.director.tick();await host.director.idle();time+=6000;}
    await until(()=>chat.length>=4);
    assert.deepEqual(chat.slice(0,4),['Tavi','Mira','Tavi','Mira'].map((name,i)=>`[AI] ${name}: ${dialogue[['forge','bread','agree','goodbye'][i]]}`));
    const entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Tavi'));
    await f.o.bot.activateEntity(f.o.entityByUuid(entity.uuid));
    const click=await host.client.next(m=>m.method==='villager.clicked');
    assert.equal(click.params.data.text,undefined);await host.receive(click);
    await until(()=>chat.some(s=>s===`[AI] Tavi: ${dialogue.welcome}`));
    await sleep(1600);f.o.bot.chat('Tavi, hello about the village');
    const heard=await host.client.next(m=>m.method==='villager.clicked');
    assert.equal(heard.params.data.text,'Tavi, hello about the village');
    await host.receive(heard);
    await until(()=>chat.filter(s=>s===`[AI] Tavi: ${dialogue.welcome}`).length===2);
    assert.deepEqual(host.client.violations,[]);
    await f.r.run('cmvillager clear');
    await f.r.run('cmvillager spawn Tavi 5 78 0 weaponsmith');
    await sleep(1600);f.o.bot.chat('Tavi, no opt-in after clear');
    await assert.rejects(host.client.next(m=>m.method==='villager.clicked',{timeoutMs:500}),/no matching message/);
    console.log('Paper proof: five landmark arrivals; Tavi/Mira four alternating recorded turns; click and addressed chat welcomed.');
  });
