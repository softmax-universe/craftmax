import {test} from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {isAbsolute} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {fixture,command,until,serverPos} from '../../driver/conformance/fixture.mjs';
import {blockViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMemory,step,initialTeamMemory,teamStep,expandBuild} from '../../minds/core/index.js';
const params={source:{x:-6,y:78,z:7},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'};
const cells=expandBuild(params),reserved=cells.map(({x,y,z})=>({x,y,z})),key=p=>`${p.x},${p.y},${p.z}`;
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
async function inventory(f,body) {
 const r=(await f.c.act('mc.query',body,{what:'inventory'})).result;
 assert.equal(r.status,'done');return r.evidence.inventory;
}
async function reset(f,helpers) {
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try {await Promise.all([once(f.o.bot,'forcedMove',{signal:controller.signal}),f.r.run('tp Owner -6 78 -6')]);}finally{clearTimeout(timer);controller.abort();}
 // Operator resets only the common trial scene, never completes helper work.
 await f.r.run('fill -1 78 -1 5 85 5 air');
 await f.r.run(`setblock ${xyz(params.source)} chest`);
 await f.r.run(`data merge block ${xyz(params.source)} {Items:[{Slot:0b,id:"${params.block}",count:64},{Slot:1b,id:"${params.block}",count:2}]}`);
 for(const h of helpers){
  assert.deepEqual(await inventory(f,h.body),[]);
  const p=h.context.moves==='walk'?{x:-4,y:78,z:-4}:{x:-4,y:82,z:-4};
  const r=(await f.c.act('mc.goto',h.body,{...p,r:1},{deadline_s:15})).result;assert.equal(r.status,'done',JSON.stringify(r));
  h.context.pos=r.evidence.pos;
 }
}
async function grade(f,helpers) {
 const expected=new Set(cells.map(key));let checked=0;
 for(let x=-1;x<=5;x++)for(let y=77;y<=81;y++)for(let z=-1;z<=5;z++) {
  const p={x,y,z};await blockViews(f,p,y===77?'minecraft:stone':expected.has(key(p))?params.block:'minecraft:air');checked++;
 }
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try {await Promise.all([once(f.o.bot,'forcedMove',{signal:controller.signal}),f.r.run('tp Owner -6 78 5')]);}finally{clearTimeout(timer);controller.abort();}
 const Vec=f.o.bot.entity.position.constructor,win=await f.o.bot.openContainer(f.o.bot.blockAt(new Vec(params.source.x,params.source.y,params.source.z)));
 try{await until(()=>win.containerItems().length===0);assert.deepEqual(win.containerItems(),[]);}finally{await win.close();}
 for(const h of helpers)assert.deepEqual(await inventory(f,h.body),[]);
 for(let slot=0;slot<27;slot++)assert.match(await f.r.run(`data get block ${xyz(params.source)} Items[{Slot:${slot}b}]`),/Found no elements|No elements/);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
 await until(()=>f.o.entities('item').length===0);assert.equal(f.o.lastError,null);assert.deepEqual(f.c.violations,[]);
 return checked;
}
async function drive(f,helpers,id,team) {
 const init=()=>team?initialTeamMemory({id,session:id,owner:f.data.owner.player,params,helpers})
  :step({kind:'build.context',body:f.body,payload:helpers.find(h=>h.body===f.body).context},initialMemory(f.body)).memory;
 let memory=init(),queue=[],active=new Map(),tape=[],sent=[],results=[];
 if(!team)memory.sequence=100000; // separate recorded reducer runs never reuse IDs
 const initial=structuredClone(memory),reduce=team?teamStep:step;
 const feed=e=>{
  const event=team?{...e,session:id}:e,out=reduce(event,memory);memory=out.memory;
  tape.push({event,output:structuredClone(out)});queue.push(...out.actions);
  if(team&&['stopping','needs-help','stop-failed'].includes(memory.status))queue=queue.filter(a=>a.kind==='mc.stop');
 };
 const auditPath=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`;
 const baseline=(await readFile(auditPath,'utf8')).trim().split('\n').filter(Boolean).length;
 const start=performance.now();
 feed(team?{kind:'team.tick'}:{kind:'job.start',body:f.body,payload:{id,kind:'build',params}});
 while(queue.length||active.size) {
  assert.ok(sent.length<2000,'bounded task count');
  for(let i=0;i<queue.length;) {
   const a=queue[i];if(a.kind!=='mc.stop'&&[...active.values()].some(p=>p.body===a.body)){i++;continue;}
   queue.splice(i,1);
   if(team&&a.kind==='mc.place') {
    const h=memory.members.find(h=>h.body===a.body),r=memory.regions[h.region];
    assert.equal(r.status,'owned');assert.equal(r.body,a.body);assert.ok(r.cells.some(p=>key(p)===key(a.payload)),'dispatch must own this exact cell');
   }
   assert.ok(a.kind.startsWith('mc.'));sent.push(a);
   const promise=f.c.act(a.kind,a.body,a.payload,{id:`${id}:${a.correlation_id}`,deadline_s:15}).then(response=>({a,response}));
   active.set(a.correlation_id,{body:a.body,promise});
  }
  assert.ok(active.size,'no queued work may deadlock');
  const {a,response}=await Promise.race([...active.values()].map(p=>p.promise));active.delete(a.correlation_id);
  assert.ok(response.result);results.push({kind:a.kind,body:a.body,...response.result});
  feed({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:response.result});
 }
 const wallMs=performance.now()-start;
 assert.equal(team?memory.status:memory.job.status,'done',JSON.stringify(team?{status:memory.status,reason:memory.reason,members:memory.members.map(h=>({body:h.body,region:h.region,job:h.memory.job}))}:memory.job));
 assert.deepEqual(results.filter(r=>r.status!=='done'),[],'no refusals, including mutual occupied/reach/support');
 const rows=(await readFile(`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
 const terminals=rows.slice(baseline).filter(r=>r.result&&typeof r.id==='string'&&r.id.startsWith(`${id}:`));
 assert.equal(terminals.length,sent.length);assert.equal(new Set(terminals.map(r=>r.id)).size,sent.length);
 assert.ok(terminals.every(r=>r.result.status==='done'),'independent operator audit must have no refusal');
 const placed=sent.filter(a=>a.kind==='mc.place');assert.equal(placed.length,66);assert.equal(new Set(placed.map(a=>key(a.payload))).size,66);
 // Independent replay of the actual receipts through the same public API.
 let replay=initial;for(const row of tape){const out=reduce(row.event,replay);assert.deepEqual(out,row.output);replay=out.memory;}
 return {wallMs,actions:sent.length,placements:placed.length,replaySteps:tape.length,allocations:memory.allocations??[],walkActions:sent.filter(a=>helpers.find(h=>h.body===a.body)?.context.moves==='walk').length};
}
test('T-JOB-team: same-owner walking golem + allay build exact hut, zero mutual occupied refusals, faster than monolithic allay',{skip:process.env.CRAFTMAX_TEAM_PAPER!=='1',timeout:900000},async t=>{
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'));assert.ok(isAbsolute(process.env.CRAFTMAX_STATE??''),'owned absolute fixture required');
 let f;t.after(async()=>{if(f?.o&&!f.o.bot._client.ended)await command(f.o,'/helper dismiss','dismissed');});
 f=await fixture(t);await f.r.run('gamerule doMobSpawning false');
 await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
 // The owned fixture host explicitly permits two bodies; both aliases share that cap.
 await command(f.o,'/helper spawn-team Dot golem','spawned');
 const appeared=(await f.c.next(m=>m.method==='body.appeared'&&m.params.body!==f.body)).params;
 assert.equal(appeared.data.owner.player,f.data.owner.player);assert.equal(appeared.data.capabilities.moves,'walk');
 await command(f.o,'/helper spawn-team Dot golem','already has');
 await command(f.o,'/helper spawn Dot','already has');
 const context=data=>({moves:data.capabilities.moves,inventory_stacks:data.capabilities.inventory_stacks,reach:4,claim,pos:data.pos,reserved});
 const helpers=[{body:appeared.body,context:context(appeared.data)},{body:f.body,context:context(f.data)}];
 const golem=await until(()=>f.o.entities('iron_golem').find(e=>f.o.customName(e)===appeared.data.name));
 // Regress low-eye floor sensing independently of the build controller: the
 // top face is visible even when a centre ray meets the adjacent floor first.
 await f.r.run(`tp ${golem.uuid} -1.5 78 4.5`);
 const floor={x:0,y:77,z:4};
 const seesFloor=async()=>{
  const r=(await f.c.act('mc.query',appeared.body,{what:'nearest_blocks'})).result;
  assert.equal(r.status,'done');return r.evidence.blocks.some(b=>key(b.pos)===key(floor));
 };
 assert.equal(await seesFloor(),true,'exposed floor top must be observed');
 await f.r.run('fill -1 78 4 -1 81 4 stone');
 assert.equal(await seesFloor(),false,'top-face sampling must not see through a wall');
 await f.r.run('fill -1 78 4 -1 81 4 air');
 const trials=[];await mkdir(new URL('../out/',import.meta.url),{recursive:true});
 const persist=passed=>writeFile(new URL('../out/team.json',import.meta.url),JSON.stringify({version:1,scope:'reference same-owner typed hut; Part of #63; not mesh basement',passed,trials},null,2)+'\n');
 await persist(false);
 for(let round=0;round<3;round++) {
  const pair={};
  for(const mode of round%2?['team','solo']:['solo','team']) {
   await reset(f,helpers);
   const out=await drive(f,helpers,`team-r${round}-${mode}`,mode==='team');
   out.checkedCells=await grade(f,helpers);pair[mode]=out;
   const p=await serverPos({...f,e:golem});assert.ok(Math.abs(p.y-78)<.05,'golem never flies/climbs the hut');
   t.diagnostic(JSON.stringify({round,mode,...out}));
  }
  trials.push(pair);await persist(false);assert.ok(pair.team.wallMs<pair.solo.wallMs,`team ${pair.team.wallMs} must beat solo ${pair.solo.wallMs} in paired round ${round}`);
 }
 await persist(true);
 t.diagnostic(`3/3 paired runs faster; each 66 exact placements / 245 checked cells / 0 refusals / 0 duplicate placements / 66 source items conserved; no live model; alternating order`);
});
