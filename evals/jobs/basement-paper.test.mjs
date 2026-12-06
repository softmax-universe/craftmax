import test from 'node:test';
import assert from 'node:assert/strict';
import {isAbsolute} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fixture,serverPos,until,command,sleep} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {awaitMineAction} from '../../driver/conformance/mine-fixture.mjs';
import {basementPlan,step as basementStep,initialMemory as initialBasementMemory} from '../../minds/core/index.js';
const cp=v=>JSON.parse(JSON.stringify(v)),xyz=p=>`${p.x} ${p.y} ${p.z}`;
const origin={x:0,y:78,z:0},staging={x:-5,y:78,z:5},drops_to={x:1,y:78,z:5};
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
async function slots(f,p){const out=[];for(let i=0;i<27;i++){
 const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${i}b}]`);
 if(/Found no elements|No elements/.test(text))continue;
 const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);out.push({slot:i,item,count});
 }await until(()=>f.o.blockAt(p.x,p.y,p.z)==='chest');await ownerChest(f,p,out);return out;}
async function drive(f,{before=async()=>{},after=async()=>{},id='basement',allowFailure=false}={}){
 let memory=initialBasementMemory(f.body);const queue=[],actions=[],results=[],tape=[];
 const feed=event=>{const saved=cp(memory),out=basementStep(cp(event),memory);assert.deepEqual(memory,saved);assert.deepEqual(out,basementStep(cp(event),saved));tape.push({event:cp(event),out:cp(out)});memory=out.memory;queue.push(...out.actions);
  if(memory.job?.status!=='running')queue.splice(0,queue.length,...queue.filter(a=>a.kind==='mc.stop'));
 };
 const states=()=>{
  const pending=f.c.inbox.filter(m=>m.method==='mc.state'&&m.params.body===f.body);f.c.inbox=f.c.inbox.filter(m=>!pending.includes(m));
  for(const s of pending)feed({kind:'mc.state',body:f.body,payload:s.params.data});
 };
 feed({kind:'basement.context',body:f.body,payload:{claim,pos:f.initialState.pos,capabilities:{moves:f.data.capabilities.moves,inventory_stacks:f.data.capabilities.inventory_stacks,reach:4}}});
 feed({kind:'job.start',body:f.body,payload:{id,kind:'basement',params:{origin,staging,drops_to}}});assert.ok(queue.length);
 for(let n=0;queue.length;n++){
  assert.ok(n<750);states();if(!queue.length)break;
  const a=queue.shift();await before(a,{memory,feed});actions.push(cp(a));
  const response=await awaitMineAction(f.c,a,{states,queue,onStop:(stop,response)=>{
   actions.push(cp(stop));results.push(cp(response.result));feed({kind:'mc.result',body:f.body,correlation_id:stop.correlation_id,payload:response.result});
  }});
  assert.ok(response.result,JSON.stringify(response));results.push(cp(response.result));
  if(!allowFailure&&response.result.status!=='done')throw new Error(JSON.stringify({action:a,result:response.result,pos:await serverPos(f),cursor:memory.job.cursor,remaining:memory.job.plan[memory.job.cursor]}));
  await after(a,response.result,{memory,feed});
  states();feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
 }
 let replay=initialBasementMemory(f.body);for(const {event,out} of tape){const got=basementStep(event,replay);assert.deepEqual(got,out);replay=got.memory;}
 return {memory,actions,results,tape};
}
test('underground 5x5x3 dirt basement: ordinary excavation + wide ramp escape + landed haul, complete inventory conservation and replay (Part of #63 only)',{skip:process.env.CRAFTMAX_BASEMENT_PAPER!=='1',timeout:600000},async t=>{
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'));assert.ok(isAbsolute(process.env.CRAFTMAX_STATE??''));
 const f=await fixture(t,{kind:'golem'});assert.equal(f.data.capabilities.moves,'walk');assert.equal(f.data.capabilities.inventory_stacks,9);
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]');
 // Untouched terrain: NO prepared access, shaft or chamber. The planner must
 // remove all 138 cells with ordinary protected dig actions. Floor and all
 // roof cells except the explicit three-cell entrance headroom are retained.
 await f.r.run('fill -6 73 -3 7 77 3 dirt');
 for(const p of [staging,drops_to])await f.r.run(`setblock ${xyz(p)} chest`);
 await f.r.run('tp Owner -6 78 -6');
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('clone -8 73 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
 const cells=[];
 for(let x=-5;x<=-1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
 for(let x=0;x<=7;x++)for(let y=74+Math.floor(x/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
 for(let z=-1;z<=1;z++)cells.push({x:-1,y:77,z});
 assert.equal(cells.length,138);
 assert.deepEqual(basementPlan(origin).flatMap(s=>s.cells??[]).map(xyz).sort(),cells.map(xyz).sort(),'planner equals independently specified excavation mask');
 for(const p of cells)await f.r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
 const expected=[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}];
 await f.r.run(`data merge block 1 115 5 {Items:[${expected.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
 const audit=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,baseline=(await readFile(audit,'utf8')).trim().split('\n').length;
 let peak=0,digs=0,duplicated=false;
 const out=await drive(f,{before:async(a,{memory})=>{
  if(a.kind==='mc.goto'||a.kind==='mc.dig')t.diagnostic(JSON.stringify({op:a.kind,target:a.payload,pos:await serverPos(f),cursor:memory.job.cursor}));
 },after:async(a,r)=>{
  if(a.kind==='mc.query'&&a.payload.what==='inventory')peak=Math.max(peak,r.evidence.inventory.length);
  if(a.kind==='mc.dig'){
   digs++;await until(()=>f.o.blockAt(a.payload.x,a.payload.y,a.payload.z)==='air');
   if(!duplicated){duplicated=true;assert.deepEqual((await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:15})).result,r);}
  }
 }});
 assert.equal(out.memory.job.status,'done',JSON.stringify(out.memory.job));assert.equal(digs,138);assert.equal(out.memory.job.cleared,138);assert.equal(out.memory.job.stored,138);assert.equal(out.memory.haul.job.moved,138);assert.equal(peak,3);
 assert.deepEqual(await slots(f,staging),[]);assert.deepEqual(await slots(f,drops_to),expected);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]'),/Test failed/);
 assert.match(await f.r.run('execute if blocks -8 73 -8 7 85 7 -8 110 -8 all'),/Test passed/);
 const rows=(await readFile(audit,'utf8')).trim().split('\n').slice(baseline).map(JSON.parse).filter(r=>r.result&&out.actions.some(a=>a.correlation_id===r.id));
 assert.equal(rows.filter(r=>r.op==='mc.dig').length,138);assert.ok(rows.every(r=>r.result.status==='done'));
 const p=await serverPos(f);assert.ok(Math.abs(p.y-78)<.1);await until(()=>Math.abs(f.o.entityByUuid(f.e.uuid).position.y-78)<.1);assert.deepEqual(f.c.violations,[]);
 const summary={scope:'underground basement execution; Part of #63 only; no owner or mesh acceptance',cleared:138,chamber:75,access:63,peakStacks:peak,delivered:138,actions:out.actions.length,replaySteps:out.tape.length,checkedCells:3328,refusals:0};
 await mkdir(new URL('../out/',import.meta.url),{recursive:true});await writeFile(new URL('../out/basement.json',import.meta.url),JSON.stringify(summary,null,2)+'\n');
 t.diagnostic(JSON.stringify(summary));
});

test('basement claim revocation refuses the actual first dig, stops once, preserves terrain/inventory and replays', {skip:process.env.CRAFTMAX_BASEMENT_PAPER!=='1',timeout:90000},async t=>{
 const f=await fixture(t,{kind:'golem'});await f.r.run('fill -6 73 -3 7 77 3 dirt');await f.r.run('tp Owner -6 78 -6');
 assert.match(await f.r.run('clone -8 73 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
 let revoked=false;
 const out=await drive(f,{id:'claim-revoked',allowFailure:true,before:async a=>{
  if(a.kind==='mc.dig'&&!revoked){revoked=true;await f.r.run('tp Owner 32 78 0');assert.match(await f.r.run('execute if entity @a[name=Owner,x=31,y=70,z=-1,dx=2,dy=16,dz=2]'),/Test passed/);await command(f.o,'/helper claim','claimed');}
 }});
 assert.equal(revoked,true);assert.equal(out.memory.job.status,'needs-help');assert.equal(out.memory.job.cleared,0);
 assert.equal(out.actions.filter(a=>a.kind==='mc.dig').length,1);assert.equal(out.actions.filter(a=>a.kind==='mc.stop').length,1);
 assert.equal(out.results.find(r=>r.status==='rejected')?.code,'not_in_claim');assert.equal(out.memory.stop,null);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if blocks -8 73 -8 7 85 7 -8 110 -8 all'),/Test passed/);assert.deepEqual(f.c.violations,[]);
 t.diagnostic(JSON.stringify({claimRefusals:1,confirmedDigs:0,stops:1,replaySteps:out.tape.length}));
});

test('basement stop interrupts a real pending dig, retains confirmed cargo, fences late result and replays', {skip:process.env.CRAFTMAX_BASEMENT_PAPER!=='1',timeout:90000},async t=>{
 const f=await fixture(t,{kind:'golem'});await f.r.run('fill -6 73 -3 7 77 3 dirt');await f.r.run('tp Owner -6 78 -6');
 let digs=0,stoppedTarget,timer;
 const out=await drive(f,{id:'stopped',allowFailure:true,before:async(a,{feed})=>{
  if(a.kind==='mc.dig'&&++digs===2){stoppedTarget=a.payload;timer=setTimeout(()=>feed({kind:'job.stop',body:f.body,payload:{}}),100);}
 }});clearTimeout(timer);
 assert.equal(out.memory.job.status,'needs-help');assert.equal(out.memory.job.failure,'owner-stop');assert.equal(out.memory.job.cleared,1);
 assert.equal(out.actions.filter(a=>a.kind==='mc.dig').length,2);assert.equal(out.actions.filter(a=>a.kind==='mc.stop').length,1);
 assert.ok(out.results.some(r=>r.status==='cancelled'&&r.code==='stopped'));assert.equal(out.memory.stop,null);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[{item:'minecraft:dirt',count:1}]);
 await sleep(1000);assert.match(await f.r.run(`execute if block ${stoppedTarget.x} ${stoppedTarget.y} ${stoppedTarget.z} dirt`),/Test passed/);
 assert.deepEqual(f.c.violations,[]);t.diagnostic(JSON.stringify({confirmedDigs:1,cancelledDigs:1,stops:1,replaySteps:out.tape.length}));
});
