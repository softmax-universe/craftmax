// Owned reference fixture: operator setup/grading only, endpoint-only helper work.
import test from 'node:test';
import assert from 'node:assert/strict';
import {isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fixture,command,until,sleep} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {initialMemory,step,dispatchable} from '../../minds/core/owner-team.js';
import {heard} from '../../minds/basement-owner/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {auditRows} from './owner-team-audit.mjs';
const cp=v=>JSON.parse(JSON.stringify(v)),xyz=p=>`${p.x} ${p.y} ${p.z}`,key=p=>`${p.x},${p.y},${p.z}`;
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
const origin={x:0,y:78,z:0},staging={x:-5,y:78,z:5},drops_to={x:1,y:78,z:5},source={x:-6,y:78,z:7};
const line='Pip, dig the basement and wall it.';
const enabled=process.env.CRAFTMAX_OWNER_TEAM_PAPER==='1';
const trials=[];
const output=new URL('../out/owner-team.json',import.meta.url);
async function persist(passed){await mkdir(new URL('../out/',import.meta.url),{recursive:true});await writeFile(output,JSON.stringify({version:1,scope:'authored recorded port; disposable reference, no live-model or production claim',passed,trials},null,2)+'\n');}
async function slots(f,p){const rows=[];for(let i=0;i<27;i++){
 const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${i}b}]`);if(/Found no elements|No elements/.test(text))continue;
 const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);rows.push({slot:i,item,count});
 }await until(()=>f.o.blockAt(p.x,p.y,p.z)==='chest');await ownerChest(f,p,rows);return rows;}
async function run(t,{width,mode}) {
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'));assert.ok(isAbsolute(process.env.CRAFTMAX_STATE??''));
 let f;
 // Register before fixture's socket-closing hook: dismiss the second body while
 // the real owner connection is still live; fixture then dismisses the first.
 t.after(async()=>{if(f?.o&&!f.o.bot._client.ended)await command(f.o,'/helper dismiss','dismissed');});
 f=await fixture(t,{kind:'golem'});
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]');
 await f.r.run('fill -6 73 -3 7 77 3 dirt');for(const p of [staging,drops_to,source])await f.r.run(`setblock ${xyz(p)} chest`);
 await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"minecraft:oak_planks",count:${width*6}}]}`);
 await command(f.o,'/helper spawn-team Dot','spawned');
 const a=(await f.c.next(m=>m.method==='body.appeared'&&m.params.body!==f.body)).params;
 const as=(await f.c.next(m=>m.method==='mc.state'&&m.params.body===a.body)).params.data;
 assert.equal(a.data.owner.player,f.data.owner.player);assert.equal(a.data.capabilities.moves,'fly');
 await f.r.run('tp Owner -6 78 -6');
 const members=[{body:f.body,owner:f.data.owner.player,slot:'dig',kind:'basement',ops:f.data.capabilities.ops,context:{claim,pos:f.initialState.pos,capabilities:{moves:f.data.capabilities.moves,inventory_stacks:f.data.capabilities.inventory_stacks,reach:4}},params:{origin,staging,drops_to}},
 {body:a.body,owner:a.data.owner.player,slot:'wall',kind:'build',ops:a.data.capabilities.ops,context:{moves:'fly',inventory_stacks:a.data.capabilities.inventory_stacks,reach:4,claim,pos:as.pos,reserved:[]},params:{source,shape:'wall',origin:{x:-5,y:78,z:-2},size:{width,height:6},block:'minecraft:oak_planks'}}];
 const cells=[];for(let x=-5;x<=-1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
 for(let x=0;x<=7;x++)for(let y=74+Math.floor(x/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
 for(let z=-1;z<=1;z++)cells.push({x:-1,y:77,z});assert.equal(cells.length,138);
 const wall=[];for(let x=-5;x<-5+width;x++)for(let y=78;y<=83;y++)wall.push({x,y,z:-2});
 // Independent expected world before action execution, including all containers.
 assert.match(await f.r.run('clone -8 73 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
 for(const p of cells)await f.r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
 for(const p of wall)await f.r.run(`setblock ${p.x} ${p.y+37} ${p.z} oak_planks`);
 await f.r.run(`data merge block ${source.x} ${source.y+37} ${source.z} {Items:[]}`);
 const expected=[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}];
 await f.r.run(`data merge block ${drops_to.x} ${drops_to.y+37} ${drops_to.z} {Items:[${expected.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
 const nonce=randomUUID().slice(0,8);
 const roots=mode==='shared'?[members]:members.map(h=>[h]);
 const hosts=roots.map((roster,i)=>({memory:initialMemory({session:`w${width}-${mode}-${i}-${nonce}`,owner:f.data.owner.player,name:'Pip',members:roster}),queue:[],tape:[]}));
 for(const h of hosts)h.initial=cp(h.memory);
 const feed=(h,e)=>{const event={...cp(e),session:h.memory.session},out=step(event,h.memory);h.tape.push({event,out:cp(out)});h.memory=out.memory;h.queue.push(...out.actions);h.queue=h.queue.filter(a=>dispatchable(a,h.memory));};
 const events=[],sent=[],requests=[],results=[];
 let calls=0;const backend=recordedBackend({directory:new URL('../recordings/owner-team/',import.meta.url)});
 const port=createModelPort({backend:{complete:r=>{calls++;return backend.complete(r);}}});
 const states=()=>{
  const pending=f.c.inbox.filter(m=>['mc.state','mc.heard'].includes(m.method)&&members.some(h=>h.body===m.params.body));f.c.inbox=f.c.inbox.filter(m=>!pending.includes(m));
  for(const s of pending){
   if(s.method==='mc.heard'){
    // One actual addressed receipt is multicast by the owner hub. Do not invent
    // a second chat to make the independent comparator do extra grounding.
    if(s.params.body!==f.body||s.params.data.text!==line)continue;
    events.push(cp(s));
    for(const h of hosts)feed(h,{...heard(s,`paper:${s.params.seq}`),body:h.memory.members[0].body});
   }else for(const h of hosts)if(h.memory.members.some(b=>b.body===s.params.body))feed(h,{kind:'mc.state',body:s.params.body,payload:s.params.data});
  }
 };
 const audit=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,baseline=auditRows(await readFile(audit,'utf8')).length;
 f.o.bot.chat(line);await until(()=>{states();return events.length>0;});assert.equal(events.length,1);
 for(let n=0;hosts.some(h=>h.queue.length);n++){
  assert.ok(n<1400);states();
  // Same fair serial round-robin physical scheduler in both modes. This exam
  // measures requests, not speed. No fabricated results or runtime RCON edits.
  for(const h of hosts){const action=h.queue.shift();if(!action)continue;if(!dispatchable(action,h.memory))continue;
   if(action.kind==='llm.complete'){requests.push(cp(action));feed(h,{...await port.dispatch(action),body:action.body});continue;}
   assert.ok(action.kind.startsWith('mc.'));sent.push(cp(action));
   const response=await f.c.act(action.kind,action.body,action.payload,{id:action.correlation_id,deadline_s:20});
   assert.equal(response.result?.status,'done',JSON.stringify({action,result:response.result}));results.push(cp(response.result));
   states();feed(h,{kind:'mc.result',body:action.body,correlation_id:action.correlation_id,payload:response.result});
  }
 }
 assert.ok(hosts.every(h=>h.memory.status==='done'),JSON.stringify(hosts.map(h=>({status:h.memory.status,reason:h.memory.reason,members:h.memory.members.map(b=>({slot:b.slot,job:b.core.job}))}))));
 assert.equal(calls,mode==='shared'?1:2);assert.equal(requests.length,calls);assert.equal(events.length,1);
 const digs=sent.filter(a=>a.kind==='mc.dig'),places=sent.filter(a=>a.kind==='mc.place');
 assert.equal(digs.length,138);assert.ok(digs.every(a=>a.body===f.body));assert.equal(new Set(digs.map(a=>key(a.payload))).size,138);
 assert.equal(places.length,width*6);assert.ok(places.every(p=>p.body===a.body));assert.equal(new Set(places.map(a=>key(a.payload))).size,width*6);
 assert.ok(places.some(p=>p.payload.y===83),'allay actually places high wall');
 for(const p of cells)await until(()=>f.o.blockAt(p.x,p.y,p.z)==='air');
 for(const p of wall)await until(()=>f.o.blockAt(p.x,p.y,p.z)==='oak_planks');
 assert.match(await f.r.run('execute if blocks -8 73 -8 7 85 7 -8 110 -8 all'),/Test passed/);
 assert.deepEqual(await slots(f,staging),[]);assert.deepEqual(await slots(f,drops_to),expected);assert.deepEqual(await slots(f,source),[]);
 for(const h of members)assert.deepEqual((await f.c.act('mc.query',h.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]'),/Test failed/);
 let rows;
 await until(async()=>{rows=auditRows(await readFile(audit,'utf8')).slice(baseline).filter(r=>r.result&&sent.some(a=>a.correlation_id===r.id));return rows.length===sent.length;});
 assert.equal(rows.length,sent.length);assert.equal(new Set(rows.map(r=>r.id)).size,sent.length);assert.ok(rows.every(r=>r.result.status==='done'));
 assert.equal(rows.filter(r=>r.op==='mc.dig').length,138);assert.equal(rows.filter(r=>r.op==='mc.place').length,width*6);
 for(const h of hosts){let m=h.initial;for(const row of h.tape){const out=step(row.event,m);assert.deepEqual(out,row.out);m=out.memory;}assert.deepEqual(m,h.memory);}
 assert.deepEqual(f.c.violations,[]);
 const summary={width,mode,modelCalls:calls,instructions:events.length,dug:138,delivered:138,placements:width*6,highestPlacement:83,worldCells:3328,ownerCells:cells.length+wall.length,actions:sent.length,refusals:0,replaySteps:hosts.reduce((n,h)=>n+h.tape.length,0)};
 trials.push(summary);await persist(false);t.diagnostic(JSON.stringify(summary));
}
// Alternate order, same two-scene suite and exact authored instruction in each mode.
for(const [width,modes] of [[1,['shared','independent']],[3,['independent','shared']]])for(const mode of modes)test(`owner-team Paper width=${width} ${mode}`,{skip:!enabled,timeout:600000},async t=>{await run(t,{width,mode});});
test('same-suite recorded requests per instruction: shared 1 vs independent 2, all physical outcomes equal',{skip:!enabled},async()=>{
 assert.equal(trials.length,4);for(const width of [1,3]){
 const pair=trials.filter(t=>t.width===width);assert.equal(pair.length,2);assert.equal(pair.find(t=>t.mode==='shared').modelCalls,1);assert.equal(pair.find(t=>t.mode==='independent').modelCalls,2);
 for(const field of ['instructions','dug','delivered','placements','highestPlacement','worldCells','ownerCells','actions','refusals'])assert.equal(pair[0][field],pair[1][field],field);
 }await persist(true);
});
