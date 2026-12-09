// The public reducer drives every helper action. Operator calls only arrange/assert.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {assertBuildRoofBudget,BUILD_ROOF_BUDGET} from './build-budget.mjs';
import {fixture} from './fixture.mjs';
import {xyz,blockViews,handViews} from './blocks-fixture.mjs';
import {once} from 'node:events';
import {until} from './fixture.mjs';
import {step,initialMemory} from '../../minds/core/index.js';
import {BUILD_BLOCKS} from '../../minds/core/build-palette.js';
import {inspectorCapture} from './inspector-capture.mjs';
const source={x:-6,y:78,z:7},origin={x:0,y:78,z:0},block='minecraft:oak_planks';
async function chest(f,count) {
 await f.r.run(`setblock ${xyz(source)} chest`);
 const stacks=[];for(let slot=0;count>0;slot++){const n=Math.min(count,64);stacks.push(`{Slot:${slot}b,id:"${block}",count:${n}}`);count-=n;}
 await f.r.run(`data merge block ${xyz(source)} {Items:[${stacks.join(',')}]}`);
 await blockViews(f,source,'minecraft:chest');
}
function expected(shape,size,at=origin) {
 const out=[];for(let y=0;y<(size.height??1);y++)for(let x=0;x<(size.width??1);x++)for(let z=0;z<(size.depth??1);z++) {
  if(shape==='hut'&&x>0&&x<size.width-1&&y>0&&y<size.height-1&&z>0&&z<size.depth-1)continue;
  out.push({x:at.x+x,y:at.y+y,z:at.z+z});
 }return out;
}
async function exact(f,shape,size,at=origin) {
 const cells=expected(shape,size,at),set=new Set(cells.map(xyz));
 // Check the entire bounding volume, including hollow interiors and one-cell halo.
 for(let x=-1;x<=(size.width??1);x++)for(let y=-1;y<=(size.height??1);y++)for(let z=-1;z<=(size.depth??1);z++) {
  const p={x:at.x+x,y:at.y+y,z:at.z+z};
  await blockViews(f,p,set.has(xyz(p))?block:p.y===77?'minecraft:stone':'minecraft:air');
 }
 await handViews(f,null);
 const q=await f.c.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(q.result.evidence.inventory,[]);
 assert.deepEqual(f.c.violations,[]);return cells.length;
}
async function drive(f,params,{before=async()=>{},waiting=async()=>{},id='build',capture}={}) {
 let memory=initialMemory(f.body);memory.sequence=f.buildSequence??0;
 const actions=[],results=[],replies=[],placements=[];let polls=0;
 const feed=e=>{const out=step(e,memory);memory=out.memory;actions.push(...out.actions);};
 feed({kind:'job.start',body:f.body,payload:{id,kind:'build',params}});
 if(capture){assert.equal(memory.job?.status,'running');capture.accept(id,params.placements);}
 const start=performance.now();let calls=0;
 while(actions.length||memory.job?.status==='waiting-material') {
  if(!actions.length) {assert.ok(++polls<=5,'bounded restock fixture');await waiting(memory,polls);feed({kind:'job.tick',body:f.body});continue;}
  const a=actions.shift();assert.ok(++calls<5000);await before(a,memory);
  assert.ok(a.kind.startsWith('mc.'),'no model or invented composite action');
  if(a.kind==='mc.reply')replies.push(a.payload.text);
  if(a.kind==='mc.place')placements.push({x:a.payload.x,y:a.payload.y,z:a.payload.z});
  const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
  assert.ok(response.result,JSON.stringify(response));results.push({kind:a.kind,...response.result});
  feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
 }
 f.buildSequence=memory.sequence;
 return {memory,results,replies,placements,polls,calls,wallMs:performance.now()-start};
}
async function ownerStock(f,expected) {
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000),bot=f.o.bot;
 try {await Promise.all([once(bot,'forcedMove',{signal:controller.signal}),f.r.run(`tp Owner ${source.x} 78 ${source.z-2}`)]);}finally{clearTimeout(timer);controller.abort();}
 const Vec=bot.entity.position.constructor;
 const win=await bot.openContainer(bot.blockAt(new Vec(source.x,source.y,source.z)));
 const actual=()=>win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot);
 try {await until(()=>JSON.stringify(actual())===JSON.stringify(expected));assert.deepEqual(actual(),expected);}finally{await win.close();}
}
async function stock(f) {
 const rows=[];
 // Read individual slots: whole-container SNBT can truncate silently.
 for(let slot=0;slot<27;slot++) {
  const text=await f.r.run(`data get block ${xyz(source)} Items[{Slot:${slot}b}]`);
  if(/Found no elements|No elements/.test(text))continue;
  const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
  assert.ok(item&&count,text);rows.push({slot,item,count});
 }
 await ownerStock(f,rows);return rows;
}
function totals(rows) {const out={};for(const {item,count} of rows)out[item]=(out[item]??0)+count;return out;}
async function conserved(f,expected,placed=[]) {
 const remaining=await stock(f);
 const q=await f.c.act('mc.query',f.body,{what:'inventory'});
 assert.equal(q.result.status,'done');assert.deepEqual(q.result.evidence.inventory,[]);await handViews(f,null);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/,'no hidden dropped materials');
 await until(()=>f.o.entities('item').length===0);
 assert.deepEqual(totals([...remaining,...placed.map(p=>({item:p.block??block,count:1}))]),expected,'per-material conservation: source + hand + placements + drops');
}
async function setup(t) {
 const f=await fixture(t);await f.r.run('gamerule doMobSpawning false');
 await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
 await f.r.run('tp Owner -6 78 -6');return f;
}
const diagnosis=j=>JSON.stringify({status:j.status,phase:j.phase,placed:j.placed,target:j.target,failure:j.failure});
const selected=process.env.CRAFTMAX_BUILD_ONLY;
if(!selected)await import('./creative-preview.test.mjs');
if(!selected||selected==='build-shape') test('T-JOB-build-shape: four named shapes at three sizes, exact blocks and hollow interiors',{timeout:600000},async t=>{
 const f=await setup(t);let cases=0,cells=0;
 for(const shape of ['floor','wall','hut','pillar'])for(const n of [3,4,5]) {
  await f.r.run('fill -1 78 -1 6 85 6 air');
  const size=shape==='floor'?{width:n,depth:n}:shape==='wall'?{width:n,height:n}:shape==='hut'?{width:n,depth:n,height:n}:{height:n};
  const count=expected(shape,size).length;await chest(f,count);await conserved(f,{[block]:count});
  const out=await drive(f,{source,shape,origin,size,block},{id:`${shape}-${n}`});
  assert.equal(out.memory.job.status,'done',diagnosis(out.memory.job));assert.equal(out.memory.job.placed,count);
  assert.equal(out.results.filter(r=>r.status!=='done').length,0,JSON.stringify(out.results.filter(r=>r.status!=='done')));
  cells+=await exact(f,shape,size);await conserved(f,{[block]:count},expected(shape,size));cases++;
  if(cases===1) {
   await chest(f,1);
   await assert.rejects(conserved(f,{[block]:count},expected(shape,size)),/per-material conservation/,'negative control: retained source item must fail');
   await chest(f,0);await conserved(f,{[block]:count},expected(shape,size));
   t.diagnostic('retained-source negative control rejected by owner/RCON conservation check');
  }
  t.diagnostic(`${shape} size=${n} exact=${count} placed=${out.memory.job.placed} wire/owner/RCON agree`);
 }
 t.diagnostic(`named-shape cases=${cases}/12; exact cells=${cells}; claim/reach refusals=0`);
});
if(!selected||selected==='build-roof') test('T-JOB-build-roof: 200 blocks inside build engineering regression budget',{timeout:600000},async t=>{
 const f=await setup(t),at={x:-7,y:81,z:-7},size={width:15,depth:14};
 const placements=expected('floor',size,at).filter(p=>!(p.x<=-3&&p.z>=5)).map(p=>({...p,block}));
 assert.equal(placements.length,200);
 // Existing perimeter supports are world fixture, not helper-made roof cells.
 await f.r.run('fill -7 78 -7 -7 80 4 stone');
 await chest(f,200);await conserved(f,{[block]:200});
 const capture=process.env.CRAFTMAX_INSPECTOR_DIR?await inspectorCapture(t,f,process.env.CRAFTMAX_INSPECTOR_DIR):null;
 const out=await drive(f,{source,placements},{id:'roof-200',capture});
 assert.equal(out.memory.job.status,'done',diagnosis(out.memory.job));assert.equal(out.memory.job.placed,200);
 for(const p of placements)await blockViews(f,p,block);
 await conserved(f,{[block]:200},placements);
 assert.equal(out.results.filter(r=>r.status!=='done').length,0);
 const trips=out.results.filter(r=>r.kind==='mc.take').length;assert.equal(trips,4);
 const rate=assertBuildRoofBudget({placed:out.memory.job.placed,placements:out.placements,results:out.results,wallMs:out.wallMs});
 if(capture)t.diagnostic(JSON.stringify(capture.finish()));
 t.diagnostic(`roof=200/200; trips=${trips}; actions=${out.calls}; rejected=0; duplicate_placements=0; wall_ms=${out.wallMs.toFixed(3)}; blocks_per_min=${rate.toFixed(3)}; engineering_budget=PASS (<=${BUILD_ROOF_BUDGET.maxWallMs}ms, >=${BUILD_ROOF_BUDGET.minBlocksPerMin} blocks/min); not launch clearance`);
});
if(!selected||selected==='build-restock') test('material chest removed mid-build: one counted reply; restock resumes the same instruction',{timeout:300000},async t=>{
 const f=await setup(t),size={width:9,depth:8};await chest(f,72);await conserved(f,{[block]:72});let removed=false,restocked=false;
 const ownerLines=[],onLine=text=>{if(text.includes('Build needs'))ownerLines.push(text);};
 f.o.bot.on('messagestr',onLine);t.after(()=>f.o.bot.off('messagestr',onLine));
 const out=await drive(f,{source,shape:'floor',origin:{x:-1,y:78,z:0},size,block},{id:'restock',before:async(a,m)=>{
  if(!removed && a.kind==='mc.view_container' && m.job.placed>=64) {
   assert.deepEqual(totals(await stock(f)),{[block]:8},'fixture removes exactly eight remaining items');
   removed=true;await f.r.run(`setblock ${xyz(source)} air`);await blockViews(f,source,'minecraft:air');
  }
 },waiting:async(m,poll)=>{
  assert.equal(m.job.id,'restock');assert.equal(m.job.placed,64);assert.equal(m.job.completed.length,64);
  if(poll===2){await chest(f,8);assert.deepEqual(totals(await stock(f)),{[block]:8});restocked=true;}
 }});
 assert.equal(out.memory.job.status,'done',diagnosis(out.memory.job));assert.ok(removed&&restocked);assert.equal(out.memory.job.placed,72);
 const missing=out.replies.filter(s=>s.startsWith('Build needs'));assert.deepEqual(missing,['Build needs 8 minecraft:oak_planks. Restock the source chest; I will continue.']);
 await until(()=>ownerLines.length===1);assert.ok(ownerLines[0].includes(missing[0]));
 assert.ok(out.results.filter(r=>r.kind==='mc.reply').every(r=>r.status==='done'&&r.code==='shown'));
 await exact(f,'floor',size,{x:-1,y:78,z:0});
 // Fixture removes eight stock items, then adds eight: net budget remains 72.
 await conserved(f,{[block]:72},expected('floor',size,{x:-1,y:78,z:0}));assert.equal(out.results.filter(r=>r.kind==='mc.place').length,72);
 t.diagnostic('72/72 exact; chest removed after64; missing reply=1 (8 minecraft:oak_planks); two read polls; restock resumes same job ID; no replacement instruction');
});
if(!selected) test('explicit mixed block list groups stacks, then repeated build skips correct cells',{timeout:120000},async t=>{
 const f=await setup(t);await chest(f,4);
 await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"${block}",count:4},{Slot:1b,id:"minecraft:stone",count:4}]}`);
 const placements=Array.from({length:8},(_,i)=>({x:i%4,y:78,z:Math.floor(i/4),block:i%2?'minecraft:stone':block}));
 const budget={[block]:4,'minecraft:stone':4};await conserved(f,budget);
 const out=await drive(f,{source,placements},{id:'mixed'});
 assert.equal(out.memory.job.status,'done',diagnosis(out.memory.job));assert.equal(out.memory.job.placed,8);
 for(const p of placements)await blockViews(f,p,p.block);
 assert.equal(out.results.filter(r=>r.kind==='mc.take').length,2,'group materials into two one-stack trips');
 await conserved(f,budget,placements);
 const repeated=await drive(f,{source,placements},{id:'mixed-repeat'});
 assert.equal(repeated.memory.job.status,'done');assert.equal(repeated.memory.job.skipped,8);assert.equal(repeated.memory.job.placed,0);
 assert.equal(repeated.results.filter(r=>['mc.take','mc.place','mc.store'].includes(r.kind)).length,0);
 await conserved(f,budget,placements);assert.deepEqual(f.c.violations,[]);
 t.diagnostic('mixed block-list=8/8; two material trips; repeat=8 skipped/0 mutations; wire/owner/RCON agree');
});
if(!selected) test('CB-2: every full-cube palette block from chest stock, no free materials',{timeout:600000},async t=>{
 const f=await setup(t);let checked=0;
 // This catalog tests placement/conservation, not ambient vegetation growth:
 // batch two puts dirt directly beside grass, which can spread before readback.
 const tickRule=await f.r.run('gamerule randomTickSpeed');
 const oldTickSpeed=tickRule.match(/: (\d+)$/)?.[1];assert.ok(oldTickSpeed,tickRule);
 try {
 await f.r.run('gamerule randomTickSpeed 0');
 for(let start=0;start<BUILD_BLOCKS.length;start+=27) {
  // Each batch is a separate measured fixture budget. Verify its leftovers before
  // removing them and its placed cells; the next batch then adds exactly two/item.
  await f.r.run('fill -1 78 -1 7 79 4 air');
  const blocks=BUILD_BLOCKS.slice(start,start+27);
  const items=count=>blocks.map((item,slot)=>`{Slot:${slot}b,id:"${item}",count:${count}}`).join(',');
  await f.r.run(`setblock ${xyz(source)} chest`);
  await f.r.run(`data merge block ${xyz(source)} {Items:[${items(2)}]}`);
  await blockViews(f,source,'minecraft:chest');
  const budget=Object.fromEntries(blocks.map(item=>[item,2]));
  await conserved(f,budget);
  const placements=blocks.map((block,i)=>({x:i%7,y:78,z:Math.floor(i/7),block}));
  const out=await drive(f,{source,placements},{id:`palette-${start}`});
  assert.equal(out.memory.job.status,'done',diagnosis(out.memory.job));
  assert.equal(out.memory.job.placed,blocks.length);
  assert.equal(out.results.filter(r=>r.status!=='done').length,0);
  for(const p of placements)await blockViews(f,p,p.block);
  await conserved(f,budget,placements);
  assert.deepEqual(totals(await stock(f)),Object.fromEntries(blocks.map(item=>[item,1])),'all unused stock returned');
  // Repeated designs neither consume stock nor place anything again.
  const repeat=await drive(f,{source,placements},{id:`palette-repeat-${start}`});
  assert.equal(repeat.memory.job.status,'done');assert.equal(repeat.memory.job.skipped,blocks.length);
  assert.equal(repeat.results.filter(r=>['mc.take','mc.place','mc.store'].includes(r.kind)).length,0);
  await conserved(f,budget,placements);
  if(start===0) {
   await f.r.run(`data merge block ${xyz(source)} {Items:[${items(2)}]}`);
   await assert.rejects(conserved(f,budget,placements),/per-material conservation/,'retained-source duplication negative control');
   await f.r.run(`data merge block ${xyz(source)} {Items:[${items(1)}]}`);
   await conserved(f,budget,placements);
  }
  checked+=blocks.length;
  t.diagnostic(`palette ${checked}/${BUILD_BLOCKS.length}: wire placements, owner blocks/chest/equipment and per-slot RCON conservation agree`);
 }
 assert.equal(checked,BUILD_BLOCKS.length);assert.deepEqual(f.c.violations,[]);
 } finally {await f.r.run(`gamerule randomTickSpeed ${oldTickSpeed}`);}
});
// CB-3 exercises the production Connector + local composite, not a privileged
// conformance executor. RCON only arranges stock and observes independent state.
if(!selected) test('CB-3: approved 24-cell multiblock design from chest; repeat and refused cell remain honest',{timeout:180000},async t=>{
 const {Connector}=await import('../../connector/index.mjs');
 const {CreativeBuilds}=await import('../../connector/creative-build.mjs');
 const {buildRequest}=await import('../src/creative-build-job.mjs');
 const {endpointConfig}=await import('../src/client.mjs');
 const {readFileSync,mkdtempSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const f=await setup(t);const old=f.c;old.close();await old.whenClosed();
 const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??new URL('./config.demo.json',import.meta.url),'utf8'));
 const ep=endpointConfig(config),root=mkdtempSync(join(tmpdir(),'cb3-paper-'));
 // The production multi-server Connector speaks WS; preserve the matrix's
 // authenticated encrypted adapter hop through the existing transparent bridge.
 let url=ep.url;
 if(new URL(url).protocol!=='ws:') {
   const {FaultProxy}=await import('../src/faultproxy.mjs');
   const proxy=await new FaultProxy({upstream:url,tls:ep.tls}).start();
   t.after(()=>proxy.close());url=proxy.url;
 }
 const receipts=[];
 const c=new Connector({servers:[{id:'reference',url,token:ep.token}],minIntervalMs:1,
   textSafety:{root,context:()=>({owner:f.data.owner.player,available:true,
     policy:{data_class:'minor',reply_chars:{minor:512,adult:512},owner_online:true,reply_allowed:true}})},
   log:e=>{if(e.direction==='to_runtime'&&e.message.result)receipts.push(e.message);}});
 t.after(()=>{c.stop();rmSync(root,{recursive:true,force:true});});
 c.start();await until(()=>c.routes.has(f.body));
 f.c={close:()=>c.stop(),violations:[],act:async(...args)=>{await new Promise(r=>setTimeout(r,150));return c.act(...args);}};
 const cells=[];
 // A contrasting notched footprint, with a real six-cell empty interior.
 for(let x=0;x<6;x++)for(let z=0;z<5;z++)if(!([2,3].includes(x)&&z>0&&z<4))
   cells.push({x,y:78,z,block:x%2?'minecraft:stone':'minecraft:oak_planks'});
 const design={revision:'paper-revision-1',origin:{x:0,y:78,z:0},cells:cells.map(p=>({...p,y:p.y-78}))};
 const budget={'minecraft:oak_planks':12,'minecraft:stone':12};
 await chest(f,12);await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"minecraft:oak_planks",count:12},{Slot:1b,id:"minecraft:stone",count:12}]}`);
 await conserved(f,budget);
 const approvals=new Map();
 const builds=new CreativeBuilds(c,({body,request,route})=>{
   const approved=approvals.get(request.approval);approvals.delete(request.approval);
   if(!approved||approved.digest!==request.digest||body!==f.body)return null;
   return {context:{moves:f.data.capabilities.moves,inventory_stacks:f.data.capabilities.inventory_stacks,reach:4,
     pos:f.initialState.pos,claim:{min:{x:-8,y:77,z:-8},max:{x:7,y:100,z:7}},reserved:request.placements.map(({x,y,z})=>({x,y,z}))},
     valid:()=>c.routes.get(body)===route};
 });t.after(()=>builds.close());
 const run=async(args,approval)=>{
   const request=buildRequest({...args,approval});approvals.set(approval,{digest:request.digest});
   const first=await builds.start({body:f.body,...args,approval});assert.equal(first.done,false);
   let result;await until(()=>{result=builds.status({body:f.body,job_id:first.job_id});return !builds.active(f.body);},90000);
   await new Promise(r=>setTimeout(r,150));return result;
 };
 const out=await run({source,design},'approved-1');
 assert.equal(out.done,true,JSON.stringify(out));assert.equal(out.placed,24);assert.equal(out.refused,0);
 for(const p of cells)await blockViews(f,p,p.block);
 for(let x=-1;x<=6;x++)for(let z=-1;z<=5;z++)for(let y=78;y<=80;y++) {
   const p={x,y,z};if(!cells.some(c=>xyz(c)===xyz(p)))await blockViews(f,p,'minecraft:air');
 }
 assert.ok(out.cells.every(cell=>receipts.some(r=>r.id===cell.receipt.id&&r.result.code==='placed')));
 await conserved(f,budget,cells);
 // Retained-source extra item is an actual failed conservation negative control.
 await f.r.run(`item replace block ${xyz(source)} container.0 with minecraft:oak_planks 1`);
 await assert.rejects(conserved(f,budget,cells),/per-material conservation/);
 await f.r.run(`item replace block ${xyz(source)} container.0 with minecraft:air`);
 await conserved(f,budget,cells);
 const repeated=await run({source,design},'approved-2');assert.equal(repeated.done,true,JSON.stringify(repeated));assert.equal(repeated.skipped,24);assert.equal(repeated.placed,0);
 await conserved(f,budget,cells);
 // A visible conflict is not overwritten; its cell has a failed/query receipt.
 const conflict={x:6,y:78,z:3,block:'minecraft:oak_planks'};
 await f.r.run('setblock 6 78 3 glass');await blockViews(f,conflict,'minecraft:glass');
 const refused=await run({source,placements:[conflict]},'approved-3');
 assert.equal(refused.done,false);assert.equal(refused.skipped,0);assert.equal(refused.refused,1);
 assert.equal(refused.cells.find(c=>c.outcome==='failed').receipt.reason,'occupied_destination');
 await blockViews(f,conflict,'minecraft:glass');await conserved(f,budget,cells);
 t.diagnostic('CB-3:24/24 two-material notched design;24 receipt IDs matched;repeat0 placed/24 skipped;conflict1 refused/not done;source+hand+world+drops conserved with retained-source negative control; owner packets/RCON agree');
});
