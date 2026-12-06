import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {fixture,serverPos,until} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {noDrops} from '../../driver/conformance/mine-fixture.mjs';
import {step,initialMemory} from '../../minds/core/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const from={x:-4,y:78,z:0},to={x:4,y:78,z:0};
const names=['dirt','stone','glass','oak_planks','cobblestone','netherrack','deepslate','gold_block','iron_block','diamond_block'];
const items=names.map((name,slot)=>({slot,item:`minecraft:${name}`,count:64}));
const xyz=p=>`${p.x} ${p.y} ${p.z}`;
async function slots(f,p){
 const out=[];for(let slot=0;slot<27;slot++){
  const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
  if(/Found no elements|No elements/.test(text))continue;
  const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);out.push({slot,item,count});
 }
 await until(()=>f.o.blockAt(p.x,p.y,p.z)==='chest');
 await ownerChest(f,p,out);return out;
}
test('walking haul: nine-slot cargo, ten mixed stacks, two level-ground trips and 640 items conserved (not basement/mesh acceptance)',{skip:process.env.CRAFTMAX_WALK_HAUL_PAPER!=='1',timeout:180000},async t=>{
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'));assert.ok(isAbsolute(process.env.CRAFTMAX_STATE??''));
 const f=await fixture(t,{kind:'golem'});
 assert.equal(f.data.capabilities.moves,'walk');assert.equal(f.data.capabilities.inventory_stacks,9);
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
 for(const p of [from,to])await f.r.run(`setblock ${xyz(p)} chest`);
 await f.r.run(`data merge block ${xyz(from)} {Items:[${items.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
 assert.deepEqual(await slots(f,from),items);assert.deepEqual(await slots(f,to),[]);
 await f.r.run('tp Owner -6 78 -6');
 const initial=(await f.c.act('mc.query',f.body,{what:'inventory'})).result;assert.deepEqual(initial.evidence.inventory,[]);
 // Full copied floor/air/container scene, altered only to the independently expected final chest contents.
 assert.match(await f.r.run('clone -8 77 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
 await f.r.run('data merge block -4 111 0 {Items:[]}');
 await f.r.run(`data merge block 4 111 0 {Items:[${items.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
 const audit=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,baseline=(await readFile(audit,'utf8')).trim().split('\n').length;
 let memory=initialMemory(f.body);const tape=[],queue=[],actions=[],results=[];let peak=0;
 const feed=event=>{const saved=cp(memory),out=step(cp(event),memory);assert.deepEqual(memory,saved);assert.deepEqual(out,step(cp(event),saved));tape.push({event:cp(event),out:cp(out)});memory=out.memory;queue.push(...out.actions);};
 feed({kind:'haul.context',body:f.body,payload:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:f.initialState.pos,capabilities:{moves:f.data.capabilities.moves,inventory_stacks:f.data.capabilities.inventory_stacks,reach:4}}});
 feed({kind:'job.start',body:f.body,payload:{id:'walk-haul',kind:'haul',params:{from,to}}});assert.ok(queue.length);
 for(let n=0;queue.length;n++){
  assert.ok(n<650);const a=queue.shift();actions.push(cp(a));
  assert.ok(['mc.goto','mc.query','mc.view_container','mc.take','mc.store','mc.stop','mc.reply'].includes(a.kind));
  if(a.kind==='mc.goto')assert.equal(a.payload.y,78,'no aerial waypoints');
  const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:15});assert.ok(response.result,JSON.stringify(response));results.push(cp(response.result));
  if(a.kind==='mc.query')peak=Math.max(peak,response.result.evidence?.inventory?.length??0);
  feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
 }
 assert.equal(memory.job.status,'done',JSON.stringify(memory.job));assert.equal(memory.job.total,640);assert.equal(memory.job.moved,640);assert.equal(peak,9);
 assert.equal(actions.filter(a=>a.kind==='mc.goto').length,4);assert.equal(actions.filter(a=>a.kind==='mc.take').length,10);assert.equal(actions.filter(a=>a.kind==='mc.store').length,10);assert.ok(results.every(r=>r.status==='done'),JSON.stringify(results.filter(r=>r.status!=='done')));
 assert.deepEqual(await slots(f,from),[]);assert.deepEqual(await slots(f,to),items);await noDrops(f);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if blocks -8 77 -8 7 85 7 -8 110 -8 all'),/Test passed/);
 const rows=(await readFile(audit,'utf8')).trim().split('\n').slice(baseline).map(JSON.parse).filter(r=>r.result&&actions.some(a=>a.correlation_id===r.id));
 for(const op of ['mc.take','mc.store'])assert.equal(rows.filter(r=>r.op===op).length,10);assert.ok(rows.every(r=>r.result.status==='done'));
 let replay=initialMemory(f.body);for(const {event,out} of tape){const got=step(event,replay);assert.deepEqual(got,out);replay=got.memory;}
 const p=await serverPos(f);assert.ok(Math.abs(p.y-78)<.1);assert.deepEqual(f.c.violations,[]);
 t.diagnostic(JSON.stringify({scope:'level-ground walking haul; not T-JOB-golem',moved:640,peakStacks:peak,trips:2,actions:actions.length,replaySteps:tape.length,checkedCells:2304,refusals:0}));
});
