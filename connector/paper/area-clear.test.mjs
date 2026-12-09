import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,sleep} from '../../driver/conformance/fixture.mjs';
import {recordedHourConnector} from './hour-connector.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {endpointConfig} from '../../driver/src/client.mjs';
import {AreaClears} from '../area-clear.mjs';
import {throughput} from './area-clear-bench.mjs';

// Owned disposable Paper only. No model, RCON excavation, or synthetic receipts.
test('whole-area 20x10x20 clear: real monotone progress, structures, floor, reconnect and cancellation', {timeout:1200000}, async t=>{
  const f=await fixture(t),wire=[];
  f.c.close();await f.c.whenClosed();
  const ledgerRoot=mkdtempSync(join(tmpdir(),'area-clear-text-'));t.after(()=>rmSync(ledgerRoot,{recursive:true,force:true}));
  const c=recordedHourConnector({servers:[{id:'paper',...endpointConfig()}],ledgerRoot,
    body:f.body,owner:f.data.owner.player,ownerOnline:()=>Boolean(f.o.bot.entity),log:e=>wire.push(e)});
  const jobs=new AreaClears(c);
  t.after(()=>{jobs.close();c.stop();});
  c.start();await until(()=>c.routes.has(f.body));
  assert.ok(c.routes.get(f.body).capabilities.ops.includes('mc.clear_area'));
  // Dirt towers plus a low cross-wall; stone landmarks must survive the filter.
  for(const [x,z] of [[-8,-8],[0,0],[8,8]])await f.r.run(`fill ${x} 78 ${z} ${x} 87 ${z} dirt`);
  await f.r.run('fill -9 78 3 8 79 3 dirt');
  await f.r.run('fill -5 78 -5 -5 82 -5 stone');
  const request={body:f.body,min:{x:-10,y:78,z:-10},max:{x:9,y:87,z:9},floor:77,blocks:['minecraft:dirt'],deadline_s:1100};
  let s=jobs.start(request),previous=0,reconnected=false;
  const start=performance.now(),samples=[];
  const read=()=>jobs.status({body:f.body,job_id:s.job_id});
  while(!s.done){
    await sleep(100);s=read();
    assert.ok(s.cells_done>=previous);previous=s.cells_done;
    assert.ok(['running','suspended','done'].includes(s.status),JSON.stringify(s));
    if(!reconnected&&s.removed>=3){
      reconnected=true;c.servers.get('paper').ws.terminate();
    }
    if(performance.now()-start>900000)assert.fail(`whole-area deadline: ${JSON.stringify(s)}`);
    if(!samples.length||s.cells_done-samples.at(-1).cells_done>=100){
      samples.push({elapsed_ms:performance.now()-start,cells_done:s.cells_done,removed:s.removed});
      console.log('progress',samples.at(-1));
    }
  }
  assert.equal(s.total,4000);assert.equal(s.cells_done,4000);assert.ok(s.removed>=58&&s.removed<=66);
  assert.equal(s.stop_unconfirmed,false);assert.equal(reconnected,true);
  const scan=()=>{
    let dirt=0,stone=0,unknown=0,floor=0;
    for(let x=-10;x<=9;x++)for(let z=-10;z<=9;z++){
      if(f.o.blockAt(x,77,z)==='stone')floor++;
      for(let y=78;y<=87;y++){
        const b=f.o.blockAt(x,y,z);if(b==null)unknown++;
        if(b==='dirt')dirt++;if(b==='stone')stone++;
      }
    }
    return {dirt,stone,unknown,floor};
  };
  await until(()=>{const v=scan();return v.dirt===0&&v.unknown===0&&v.stone===5&&v.floor===400;});
  assert.match(await f.r.run('fill -10 78 -10 9 87 9 air replace dirt'),/No blocks|0 blocks|no blocks/i);
  const removed=wire.filter(e=>e.direction==='to_runtime'&&e.message.result?.evidence?.changed?.length).length;
  console.log('AREA_CLEAR_RESULT',JSON.stringify({elapsed_ms:performance.now()-start,final:s,scan:scan(),removed_receipts:removed,samples}));
  // Fresh solid patch: cancel during actual breaking, then both packet and RCON
  // views remain unchanged after the acknowledged Stop (not after request start).
  await f.r.run('fill -3 78 -3 3 79 3 dirt');await sleep(200);
  // Open the adapter-owned Stop menu before work. Deliberately widen only the
  // connector's pacing gap so the owner clicks BETWEEN native child receipts.
  const menu=await c.act('menu.open',f.body,{title:'Clear control',items:[]});
  assert.equal(menu.result.code,'menu_opened');
  await until(()=>f.o.bot.currentWindow?.slots[26]?.name==='barrier');
  const server=c.servers.get('paper'),gap=server.connectionGap;server.connectionGap=15000;
  const cancel=jobs.start({...request,min:{x:-3,y:78,z:-3},max:{x:3,y:79,z:3},deadline_s:120});
  await until(()=>jobs.status({body:f.body,job_id:cancel.job_id}).removed>=2,60000);
  const beforeStop=jobs.status({body:f.body,job_id:cancel.job_id});
  const childCount=wire.filter(e=>e.direction==='to_adapter'&&e.message.method==='mc.clear_area').length;
  await f.o.bot.clickWindow(26,0,0);
  await until(()=>!jobs.active(f.body));
  server.connectionGap=gap;
  const final=jobs.status({body:f.body,job_id:cancel.job_id});
  assert.equal(final.status,'owner_stopped');assert.equal(final.done,false);assert.ok(final.cells_done<final.total);
  assert.equal(final.cells_done,beforeStop.cells_done);assert.equal(final.stop_unconfirmed,false);
  assert.ok(wire.some(e=>e.direction==='to_runtime'&&e.message.method==='body.stopped'));
  assert.equal(wire.filter(e=>e.direction==='to_adapter'&&e.message.method==='mc.clear_area').length,childCount);
  assert.equal(wire.some(e=>e.direction==='to_runtime'&&e.message.method==='menu.chosen'),false);
  await sleep(200);const before=scan();await sleep(1200);
  assert.deepEqual(scan(),before);assert.deepEqual(jobs.status({body:f.body,job_id:cancel.job_id}),final);
  assert.ok(before.dirt>0);assert.match(await f.r.run('execute if block 0 77 0 stone'),/Test passed/);
  assert.equal(wire.filter(e=>e.direction==='to_adapter'&&e.message.method==='mc.clear_area').length<1000,true);
  await throughput(f,c,jobs);
});
