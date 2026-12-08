import test from 'node:test';
import assert from 'node:assert/strict';
import {initialForestryMemory,forestryStep,forestryTree} from '../core/forestry.js';
const cp=v=>JSON.parse(JSON.stringify(v)),key=p=>`${p.x},${p.y},${p.z}`;
const base={x:0,y:64,z:0},air='minecraft:air',dirt='minecraft:dirt';
const claim={min:{x:-10,y:60,z:-10},max:{x:10,y:85,z:10}};
const ops=['mc.query','mc.goto','mc.dig','mc.place','mc.pickup','mc.stop'];
function rig({height=3,width=1,species='oak',saplings=4,dirtCount=3,moves='walk',bodyWidth=.6,atomicLogGuard=true,scaffoldCustody=true,treeCustody=true,inventorySlots=9,ownerClaim=claim,visible=()=>true,arrival=p=>p,reject=()=>false}={}) {
  const world=new Map(),set=(p,block)=>world.set(key(p),{pos:cp(p),block});
  for(let x=-5;x<=3;x++)for(let z=-3;z<=3;z++)set({x,y:63,z},'minecraft:grass_block');
  for(let x=0;x<width;x++)for(let z=0;z<width;z++) {
    for(let y=64;y<64+height;y++)set({x,y,z},`minecraft:${species}_log`);
    set({x:x===0?-1:width,y:63+height,z},`minecraft:${species}_leaves`);
  }
  for(const {pos:p,block} of [...world.values()])if(block.endsWith('_log')){
    for(const [x,y,z] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){
      const q={x:p.x+x,y:p.y+y,z:p.z+z};if(!world.has(key(q)))set(q,air);
    }
  }
  const stacks=[...(dirtCount?[{item:dirt,count:dirtCount}]:[]),...(saplings?[{item:`minecraft:${species}_sapling`,count:saplings}]:[])];
  let memory=initialForestryMemory('tree-body'),queue=[],pos={x:-1,y:64,z:0};
  const mutations=[],trace=[],snapshots=[];
  const count=item=>stacks.filter(s=>s.item===item).reduce((n,s)=>n+s.count,0);
  const adjust=(item,n)=>{let s=stacks.find(s=>s.item===item);if(!s){s={item,count:0};stacks.push(s);}s.count+=n;assert.ok(s.count>=0);if(!s.count)stacks.splice(stacks.indexOf(s),1);assert.ok(stacks.length<=inventorySlots,'physical inventory capacity');};
  const send=(kind,payload={},correlation_id)=>{
    const before=cp(memory),event={body:'tree-body',kind,payload,...(correlation_id?{correlation_id}:{})};
    const out=forestryStep(event,memory);assert.deepEqual(memory,before,'pure: input memory unchanged');
    assert.deepEqual(forestryStep(cp(event),cp(memory)),out,'deterministic');
    memory=cp(out.memory);snapshots.push(cp(memory));queue.push(...out.actions);return out;
  };
  const apply=a=>{
    const p={x:a.payload.x,y:a.payload.y,z:a.payload.z};trace.push(cp(a));
    const inClaim=p=>['x','y','z'].every(k=>p[k]>=ownerClaim.min[k]&&p[k]<=ownerClaim.max[k]);
    if(['mc.dig','mc.place','mc.goto'].includes(a.kind))assert.ok(inClaim(p),'action within owner claim');
    if(a.kind==='mc.query')return {status:'done',code:'queried',evidence:a.payload.what==='inventory'?{what:'inventory',inventory:cp(stacks)}:{what:'nearest_blocks',blocks:cp([...world.values()].filter(b=>visible(b,pos,memory.job.phase)))}};
    if(a.kind==='mc.goto') {
      assert.ok(Number.isInteger(a.payload.r)&&a.payload.r>=1&&a.payload.r<=8,'wire-valid navigation radius');
      const actual=arrival(p,memory.job.phase);
      assert.ok(Math.hypot(actual.x-p.x,actual.y-p.y,actual.z-p.z)<=1);
      if(moves==='walk') {
        assert.notEqual(world.get(key({...actual,y:actual.y-1}))?.block,air,'supported arrival');
        assert.ok(world.get(key({...actual,y:actual.y-1})),'known support');
        assert.ok(!world.has(key(actual))||world.get(key(actual)).block===air,'feet not occupied');
      }
      pos=cp(actual);return {status:'done',code:'arrived',evidence:{pos:cp(pos)}};
    }
    if(a.kind==='mc.stop')return {status:'done',code:'stopped',evidence:{}};
    if(a.kind==='mc.pickup')return {status:'rejected',code:'no_item',evidence:{}};
    if(reject(a,mutations))return {status:'rejected',code:'occupied'};
    const from=world.get(key(p))?.block??air;
    const dist=Math.hypot(...['x','y','z'].map(k=>pos[k]-(p[k]+.5)));assert.ok(dist<=4,`physical feet reach ${dist}`);
    if(a.kind==='mc.dig') {
      if(from.endsWith('_log')&&[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].some(([x,y,z])=>/glass|planks|stairs|slab|door|torch/.test(world.get(key({x:p.x+x,y:p.y+y,z:p.z+z}))?.block)))return {status:'rejected',code:'unbreakable'};
      assert.equal(from,a.payload.expectedBlock);assert.notDeepEqual(p,pos,'never dig occupied feet');
      set(p,air);adjust(from,1);
    } else {
      assert.equal(from,air,'never replace a block');assert.ok(count(a.payload.block)>0,'real carried item');
      assert.ok(world.get(key({...p,y:p.y-1}))&&world.get(key({...p,y:p.y-1})).block!==air,'bottom support');
      adjust(a.payload.block,-1);set(p,a.payload.block);
      if(a.payload.block===dirt)assert.equal(memory.job.pillar_blocks.at(-1).state,'pending','intent persisted before effect');
    }
    mutations.push(cp(a));return {status:'done',code:a.kind==='mc.dig'?'broken':'placed',evidence:{changed:[{pos:p,from,to:a.kind==='mc.dig'?air:a.payload.block}],held:cp(stacks[0]??null)}};
  };
  const next=(receipt=true,pushState=true)=>{
    const a=queue.shift();assert.ok(a,'queued action');const r=apply(a);
    if(receipt){
      send('mc.result',r,a.correlation_id);
      if(a.kind==='mc.stop'&&pushState)send('mc.state',{pos:cp(pos)});
    }
    return a;
  };
  const run=()=>{let n=0;while(queue.length){assert.ok(++n<1000,'bounded');next();}return memory;};
  const until=predicate=>{let n=0;while(!predicate()){assert.ok(++n<1000);next();}};
  const disconnect=()=>{send('transport.lost');queue=[];memory=cp(memory);send('job.resume',{pos:cp(pos)});};
  send('forestry.context',{claim:ownerClaim,pos:cp(pos),moves,width:bodyWidth,reach:4,atomicLogGuard,scaffoldCustody,treeCustody,inventorySlots,ops});
  return {send,next,run,until,disconnect,world,set,mutations,trace,snapshots,stacks,
    get memory(){return memory;},get queue(){return queue;},get pos(){return pos;},
    start:()=>send('job.start',{id:'one',kind:'forestry',params:{base}})};
}
test('pause during scaffold-soil discovery resumes discovery before access-plan use',()=>{
 const r=rig({height:6,visible:(b,pos,phase)=>key(b.pos)!=='-3,63,0'||phase!=='discover'||pos.x!==-1});
 r.start();r.next();assert.ok(r.memory.job.tree);assert.equal(r.memory.job.coverageVerified,false);
 r.send('job.pause');while(r.queue[0]?.kind!=='mc.stop')r.queue.shift();r.run();
 assert.equal(r.memory.job.status,'paused');
 r.send('job.resume',{pos:r.pos});r.run();clean(r,{logs:6,planted:1});
});
for(const commands of [['job.cancel','job.pause'],['job.pause','job.cancel']])test(`cancel is monotonic across ${commands.join(' then ')}`,()=>{
 const r=rig({height:6});r.start();r.until(()=>r.memory.job.phase==='cut-scan');
 for(const command of commands)r.send(command);
 while(r.queue[0]?.kind!=='mc.stop')r.queue.shift();r.run();
 assert.equal(r.memory.job.status,'cancelled');assert.deepEqual(r.memory.job.pillar_blocks,[]);
 const cuts=r.mutations.length;r.send('job.resume',{pos:r.pos});r.run();assert.equal(r.mutations.length,cuts);
});
test('wide scaffold preflights the staging waypoint before any placement',()=>{
 const r=rig({height:5,bodyWidth:1.4,ownerClaim:{min:{...claim.min,x:-3},max:claim.max}});
 r.start();r.run();assert.equal(r.mutations.length,0);assert.equal(r.memory.job.reason,'no-bounded-scaffold');
});
test('forestry refuses an adapter without a trusted atomic log guard before mutation',()=>{
 const r=rig({height:6,atomicLogGuard:false});
 r.start();r.run();assert.equal(r.memory.job.reason,'atomic-log-guard-required');
 assert.equal(r.mutations.length,0);
});
test('wide walking body plans an offset platform without cutting first',()=>{
 const r=rig({height:5,bodyWidth:1.4});r.start();r.next();
 assert.equal(r.memory.job.wide,true);
 assert.deepEqual(r.memory.job.scaffold,[{x:-3,y:64,z:1},{x:-2,y:64,z:0},{x:-2,y:65,z:0},{x:-2,y:65,z:-1}]);
 assert.deepEqual(r.memory.job.approach,{x:-1,y:66,z:0});
 assert.equal(r.mutations.length,0);
});
function clean(r,{logs,planted}) {
  assert.equal(r.memory.job.status,'done',r.memory.job.reason);
  assert.equal(r.memory.job.remaining.length,0);
  assert.deepEqual(r.memory.job.pillar_blocks,[]);
  assert.equal(r.memory.job.planted,planted);
  assert.equal(r.mutations.filter(a=>a.kind==='mc.dig'&&a.payload.expectedBlock.endsWith('_log')).length,logs);
  const pillars=r.mutations.filter(a=>a.kind==='mc.place'&&a.payload.block===dirt);
  assert.ok(r.snapshots.every(s=>(s.job?.pillar_blocks.length??0)<=4),'at most four live scaffold blocks');
  for(const a of pillars)assert.equal(r.world.get(key(a.payload)).block,air,'all placed dirt removed');
}
test('single natural tree completes and replants matching sapling on original soil',()=>{const r=rig();r.start();r.run();clean(r,{logs:3,planted:1});assert.equal(r.world.get('0,64,0').block,'minecraft:oak_sapling');assert.equal(r.world.get('0,63,0').block,'minecraft:grass_block');});
for(const marker of ['oak_planks','stone_slab','oak_stairs','oak_door','iron_door','torch','wall_torch','redstone_wall_torch','glass','red_stained_glass','glass_pane','oak_trapdoor']) {
  test(`player-build protection: adjacent ${marker} refuses before any block mutation`,()=>{const r=rig();r.set({x:1,y:65,z:0},`minecraft:${marker}`);r.start();r.run();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.mutations.length,0);});
}
test('ungrounded, leafless and one-log poles are not natural trees',()=>{
  for(const kind of ['stone','leaves','one']){const r=rig({height:kind==='one'?1:3});if(kind==='stone')r.set({x:0,y:63,z:0},'minecraft:stone');if(kind==='leaves')r.set({x:-1,y:66,z:0},air);r.start();r.run();assert.equal(r.mutations.length,0);}
});
test('tall single trunk uses supported three-dirt staircase, removes all and replants',()=>{const r=rig({height:6});r.start();r.run();clean(r,{logs:6,planted:1});assert.equal(r.mutations.filter(a=>a.kind==='mc.place'&&a.payload.block===dirt).length,3);});
test('tall 2x2 spruce completes every column and replants all four soil cells',()=>{const r=rig({height:5,width:2,species:'spruce'});r.start();r.run();clean(r,{logs:20,planted:4});});
test('2x2 harvest/replant survives every trusted unsent dispatch boundary',()=>{
 const options={height:5,width:2,species:'spruce'},baseline=rig(options);baseline.start();baseline.run();
 for(const command of ['job.pause','job.cancel','transport.lost'])for(let boundary=0;boundary<baseline.trace.length;boundary++){
  const r=rig(options);r.start();for(let i=0;i<boundary;i++)r.next();
  const a=r.queue.shift();r.queue.length=0;r.send(command,{undispatched:a.correlation_id});
  if(command==='transport.lost')r.send('job.resume',{pos:r.pos});r.run();
  if(r.memory.job.status==='paused'){r.send('job.resume',{pos:r.pos});r.run();}
  assert.equal(r.memory.job.status,command==='job.cancel'?'cancelled':'done',`${command} boundary ${boundary} ${a.kind}: ${r.memory.job.reason}`);
  assert.deepEqual(r.memory.job.pillar_blocks,[]);
  if(command!=='job.cancel')clean(r,{logs:20,planted:4});
 }
});
test('no sapling is not an error; never substitute another species',()=>{const r=rig({saplings:0});r.stacks.push({item:'minecraft:birch_sapling',count:4});r.start();r.run();clean(r,{logs:3,planted:0});});
test('trees beyond bounded walking scaffold fail before cutting or placing',()=>{const r=rig({height:12});r.start();r.run();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.mutations.length,0);});
test('fly capability completes taller trunk without gratuitous scaffold',()=>{const r=rig({height:12,moves:'fly'});r.start();r.run();clean(r,{logs:12,planted:1});});
test('claim clipping never silently authorizes part of a 2x2 tree',()=>{const r=rig({width:2,species:'spruce',ownerClaim:{min:claim.min,max:{...claim.max,x:0}}});r.start();r.run();assert.equal(r.mutations.length,0);});
test('insufficient plain dirt refuses before any mutation; rooted dirt is not scaffold',()=>{const r=rig({height:6,dirtCount:0});r.stacks.push({item:'minecraft:rooted_dirt',count:4});r.start();r.run();assert.equal(r.memory.job.reason,'need-plain-dirt');assert.equal(r.mutations.length,0);});
for(const phase of ['supplies','scaffold-arrival','scaffold-stance'])test(`reconnect at ${phase} repeats supplies and stance preflight`,()=>{
 const r=rig({height:6});r.start();r.until(()=>r.memory.job.phase===phase);
 r.stacks.find(s=>s.item===dirt).count=1;
 r.disconnect();r.run();assert.equal(r.memory.job.reason,'need-plain-dirt');assert.equal(r.mutations.length,0);
});
test('reconnect after partial scaffold cleans then rebuilds through fresh preflight',()=>{
 const r=rig({height:6});r.start();r.until(()=>r.mutations.filter(a=>a.kind==='mc.place').length===1);
 r.disconnect();r.run();clean(r,{logs:6,planted:1});
 assert.equal(r.mutations.filter(a=>a.kind==='mc.place'&&a.payload.block===dirt).length,4);
});
for(const command of ['transport.lost','job.pause','job.cancel','body.gone'])test(`uncertain pickup survives ${command} without a second untargeted collection`,()=>{
 const r=rig();r.start();r.until(()=>r.queue[0]?.kind==='mc.pickup');
 const a=r.next(false);r.send(command);r.queue.length=0;
 assert.equal(r.memory.job.uncertain.correlation_id,a.correlation_id);
 if(command!=='body.gone'){
  // Reattach after discarding the entire old host dispatch queue.
  r.disconnect();r.run();assert.equal(r.memory.job.reason,'unconfirmed-pickup');
  r.disconnect();r.run();assert.equal(r.memory.job.status,'needs-help');
 }
 assert.equal(r.trace.filter(a=>a.kind==='mc.pickup').length,1);
 assert.equal(r.send('job.start',{id:'two',kind:'forestry',params:{base}}).actions.length,0);
});
for(const result of [{status:'failed',code:'interrupted'},{status:'done',code:'picked_up',evidence:{}}])test(`unconfirmed pickup receipt ${result.status} retains identity`,()=>{
 const r=rig();r.start();r.until(()=>r.queue[0]?.kind==='mc.pickup');const a=r.queue.shift();
 r.send('mc.result',result,a.correlation_id);r.run();
 assert.equal(r.memory.job.uncertain.correlation_id,a.correlation_id);
 r.disconnect();r.run();assert.equal(r.memory.job.reason,'unconfirmed-pickup');
 assert.equal(r.trace.filter(a=>a.kind==='mc.pickup').length,0);
});
test('replant refuses a different allowed soil rather than accepting set membership',()=>{
 const r=rig();r.start();r.until(()=>r.memory.job.phase==='plant-scan');
 assert.equal(r.memory.job.tree.rootSoils['0,64,0'],'minecraft:grass_block');
 r.set({x:0,y:63,z:0},'minecraft:podzol');r.run();
 assert.equal(r.memory.job.reason,'original-soil-changed');
 assert.equal(r.mutations.filter(a=>a.kind==='mc.place').length,0);
});
test('a replacement log after an uncertain cut is never retried without tree custody',()=>{
 const r=rig({treeCustody:false});r.start();r.until(()=>r.queue[0]?.kind==='mc.dig');
 const a=r.next(false);r.set({x:a.payload.x,y:a.payload.y,z:a.payload.z},'minecraft:oak_log');
 r.disconnect();r.run();assert.equal(r.memory.job.reason,'unconfirmed-cut');
 assert.equal(r.mutations.filter(b=>b.kind==='mc.dig'&&key(b.payload)===key(a.payload)).length,1);
 assert.equal(r.memory.job.uncertain.correlation_id,a.correlation_id);
});
test('sapling placement requires original tree/soil custody through commit',()=>{
 const r=rig({treeCustody:false});r.start();r.run();
 assert.equal(r.memory.job.reason,'exclusive-tree-custody-required');
 assert.equal(r.mutations.filter(a=>a.kind==='mc.place').length,0);
});
test('tree custody loss after a plant scan fences the queued sapling before soil edits',()=>{
 const r=rig();r.start();r.until(()=>r.memory.job.phase==='plant');
 r.send('forestry.custody_lost');while(r.queue[0]?.kind!=='mc.stop')r.queue.shift();
 r.set({x:0,y:63,z:0},'minecraft:podzol');r.run();
 assert.equal(r.memory.context.treeCustody,false);
 assert.equal(r.mutations.filter(a=>a.kind==='mc.place').length,0);
 assert.equal(r.memory.job.status,'needs-help');
});
test('custody revocation is terminal for a scaffold-free job across Stop and reconnect',()=>{
 const r=rig();r.start();r.until(()=>r.memory.job.phase==='cut-scan');
 r.queue.length=0;r.send('forestry.custody_lost');r.run();
 assert.equal(r.memory.job.custodyLost,true);assert.equal(r.memory.job.status,'needs-help');
 assert.equal(r.mutations.length,0);
 for(let i=0;i<2;i++){
  assert.deepEqual(r.send('job.resume',{pos:r.pos}).actions,[]);
  r.disconnect();r.run();assert.equal(r.mutations.length,0);
 }
});
for(const cmd of ['job.pause','job.cancel','transport.lost'])test(`trusted unsent cleanup disposition permits cleanup after ${cmd}`,()=>{
 const r=rig({height:6});r.start();r.until(()=>r.memory.job.phase==='cleanup-dig');
 const a=r.queue.shift();r.send(cmd,{undispatched:a.correlation_id});
 if(cmd==='transport.lost')r.send('job.resume',{pos:r.pos});
 r.run();assert.deepEqual(r.memory.job.pillar_blocks,[]);
 assert.equal(r.memory.job.status,cmd==='job.pause'?'paused':cmd==='job.cancel'?'cancelled':'done');
});
for(const picked of [false,true])test(`confirmed pickup stage (${picked}) is not repeated on reconnect`,()=>{
 const r=rig();r.start();r.until(()=>r.memory.job.phase==='pickup');const a=r.queue.shift();
 r.send('mc.result',picked?{status:'done',code:'picked_up',evidence:{item:'minecraft:oak_sapling',count:1}}:{status:'rejected',code:'no_item'},a.correlation_id);
 assert.equal(r.memory.job.pickupComplete,true);r.disconnect();r.run();
 assert.equal(r.memory.job.status,'done');assert.equal(r.trace.filter(a=>a.kind==='mc.pickup').length,0);
});
test('wide preflight refuses its occupied fourth scaffold cell before any mutation',()=>{
 const r=rig({height:5,bodyWidth:1.4});r.set({x:-2,y:65,z:-1},'minecraft:stone');
 r.start();r.run();assert.equal(r.memory.job.reason,'no-bounded-scaffold');assert.equal(r.mutations.length,0);
});
test('inventory preflight reserves harvest slots without spending scaffold recovery room',()=>{
 const r=rig({height:5,bodyWidth:1.4,dirtCount:4});
 for(const item of ['stone','cobblestone','sand','gravel','granite','andesite','diorite'])r.stacks.push({item:`minecraft:${item}`,count:64});
 assert.equal(r.stacks.length,9);r.start();r.run();
 assert.equal(r.memory.job.reason,'need-inventory-room');assert.equal(r.mutations.length,0);
 assert.deepEqual(r.memory.job.pillar_blocks,[]);
});
test('unused revoked context cannot admit the first job without fresh authority',()=>{
 const r=rig();r.send('forestry.custody_lost');assert.equal(r.memory.needsContext,true);
 assert.deepEqual(r.start().actions,[]);assert.equal(r.memory.job,null);
 r.send('forestry.context',{...r.memory.context,pos:r.pos,treeCustody:true,scaffoldCustody:true});
 r.start();r.run();clean(r,{logs:3,planted:1});
});
test('one reserved harvest slot preserves room to return every scaffold dirt block',()=>{
 const r=rig({height:6});
 for(const item of ['stone','cobblestone','sand','gravel','granite','andesite'])r.stacks.push({item:`minecraft:${item}`,count:64});
 r.start();r.run();clean(r,{logs:6,planted:1});
 assert.equal(r.stacks.find(s=>s.item===dirt).count,3);
});
for(const reconnect of [false,true])test(`scaffold-free initial supplies cannot bypass capacity preflight (reconnect=${reconnect})`,()=>{
 const r=rig({height:2,inventorySlots:1,saplings:0,dirtCount:0});r.stacks.push({item:'minecraft:oak_log',count:63});
 r.start();r.until(()=>r.memory.job.phase==='supplies');
 if(reconnect)r.disconnect();r.run();
 assert.equal(r.memory.job.reason,'need-inventory-room');assert.equal(r.mutations.length,0);
 assert.equal(r.memory.job.suppliesVerified,false);
});
test('disconnect mid-cut preserves ledger, stop-barriers, resumes remaining logs and cleans',()=>{
  const r=rig({height:5,width:2,species:'spruce'});r.start();r.until(()=>r.mutations.some(a=>a.kind==='mc.dig'&&a.payload.expectedBlock.endsWith('_log')));
  assert.equal(r.memory.job.pillar_blocks.length,3);r.disconnect();assert.equal(r.queue[0].kind,'mc.stop');r.run();clean(r,{logs:20,planted:4});
  const digs=r.mutations.filter(a=>a.kind==='mc.dig'&&a.payload.expectedBlock.endsWith('_log'));assert.equal(new Set(digs.map(a=>key(a.payload))).size,20,'no confirmed log replay');
  assert.equal(r.mutations.filter(a=>a.kind==='mc.place'&&a.payload.block===dirt).length,3,'no scaffold replay');
});
test('reconnect with occluded lower support cleans and rebuilds instead of reusing unseen footing',()=>{
 const r=rig({height:6,visible:(b,pos,phase)=>phase!=='recover'||key(b.pos)!=='-2,64,0'});
 r.start();r.until(()=>r.mutations.some(a=>a.kind==='mc.dig'&&a.payload.expectedBlock.endsWith('_log')));
 r.disconnect();r.run();assert.equal(r.memory.job.status,'done',JSON.stringify({job:r.memory.job,trace:r.trace.slice(-15)}));clean(r,{logs:6,planted:1});
 assert.equal(r.mutations.filter(a=>a.kind==='mc.place'&&a.payload.block===dirt).length,6);
});
test('lost cut receipt reconciles explicit air, but never treats scan omission as air',()=>{
  for(const omit of [false,true]){const r=rig({height:6});r.start();r.until(()=>r.queue[0]?.kind==='mc.dig');const a=r.next(false);if(omit)r.world.delete(key(a.payload));r.disconnect();r.run();if(omit){assert.equal(r.memory.job.reason,'unconfirmed-cut');assert.equal(r.memory.job.pillar_blocks.length,0,'confirmed scaffold still cleaned');}else clean(r,{logs:6,planted:1});}
});
for(const command of ['job.pause','job.cancel'])test(`${command} durably cleans confirmed pillar before settlement`,()=>{
  const r=rig({height:6});r.start();r.until(()=>r.mutations.some(a=>a.kind==='mc.dig'&&a.payload.expectedBlock.endsWith('_log')));
  r.send(command); // discard unsent work before dispatching the stop barrier
  while(r.queue[0]?.kind!=='mc.stop')r.queue.shift();r.run();
  assert.equal(r.memory.job.status,command==='job.pause'?'paused':'cancelled');assert.deepEqual(r.memory.job.pillar_blocks,[]);
  if(command==='job.pause'){r.send('job.resume',{pos:r.pos});r.run();clean(r,{logs:6,planted:1});}
});
test('discarded queued placement clears only on explicit post-Stop air, then pause can resume',()=>{
 const r=rig({height:6});r.start();r.until(()=>r.queue[0]?.kind==='mc.place');
 const discarded=r.queue.shift(),{x,y,z}=discarded.payload;r.set({x,y,z},air);
 r.send('job.pause');r.run();assert.equal(r.memory.job.status,'paused');assert.deepEqual(r.memory.job.pillar_blocks,[]);
 r.send('job.resume',{pos:r.pos});r.run();clean(r,{logs:6,planted:1});
});
test('commit-time guard catches a build marker placed after the final cut scan',()=>{
 const r=rig();r.start();r.until(()=>r.queue[0]?.kind==='mc.dig');
 r.set({x:1,y:66,z:0},'minecraft:glass');r.run();assert.equal(r.mutations.length,0);assert.equal(r.memory.job.reason,'unbreakable');
});
test('uncertain scaffold placement is retained, never inferred owned from visible dirt',()=>{
  const r=rig({height:6});r.start();r.until(()=>r.queue[0]?.kind==='mc.place');const a=r.next(false);r.disconnect();r.run();
  assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.reason,'uncertain-placement');assert.equal(r.memory.job.pillar_blocks[0].state,'pending');
  assert.equal(r.world.get(key(a.payload)).block,dirt);assert.equal(r.mutations.filter(a=>a.kind==='mc.dig').length,0);
  const out=r.send('job.start',{id:'two',kind:'forestry',params:{base}});assert.equal(out.actions.length,0);assert.equal(r.memory.job.id,'one');
});
test('cleanup never removes a replacement block, nor forgets its obligation',()=>{
  const r=rig({height:6});r.start();r.until(()=>r.memory.job.phase==='cleanup-scan');const b=r.memory.job.pillar_blocks.at(-1);r.set(b.pos,'minecraft:stone');r.run();
  assert.equal(r.memory.job.reason,'pillar-not-confirmed-dirt');assert.equal(r.memory.job.pillar_blocks.length,2);assert.equal(r.world.get(key(b.pos)).block,'minecraft:stone');
});
test('scaffold requires trusted exclusive writer custody before any placement',()=>{
 const r=rig({height:6,scaffoldCustody:false});r.start();r.run();
 assert.equal(r.memory.job.reason,'exclusive-scaffold-custody-required');assert.equal(r.mutations.length,0);
});
test('custody loss fences identical replacement dirt and retains the cleanup obligation',()=>{
 const r=rig({height:6});r.start();r.until(()=>r.memory.job.phase==='cleanup-scan');
 const b=r.memory.job.pillar_blocks.at(-1);r.send('forestry.custody_lost');
 r.set(b.pos,air);r.set(b.pos,dirt); // Same material is not continued ownership.
 while(r.queue[0]?.kind!=='mc.stop')r.queue.shift();r.run();
 assert.equal(r.memory.job.reason,'scaffold-custody-lost');assert.equal(r.world.get(key(b.pos)).block,dirt);
 assert.equal(r.memory.job.pillar_blocks.length,3);
 r.send('job.resume',{pos:r.pos});r.run();assert.equal(r.world.get(key(b.pos)).block,dirt);
 assert.ok(r.memory.job.pillar_blocks.every(b=>b.state==='custody-lost'));
});
test('new marker after discovery stops the next cut',()=>{const r=rig();r.start();r.until(()=>r.memory.job.phase==='cut-scan');r.set({x:1,y:66,z:0},'minecraft:glass');r.run();assert.equal(r.mutations.filter(a=>a.kind==='mc.dig').length,0);});
test('wrong-body, stale result and invalid input do not advance the skill',()=>{const r=rig();const before=cp(r.memory);assert.deepEqual(forestryStep({body:'other',kind:'job.start'},r.memory).memory,before);r.start();const n=r.memory.sequence;r.send('mc.result',{status:'done',code:'queried',evidence:{what:'nearest_blocks',blocks:[]}},'stale');assert.equal(r.memory.sequence,n);});
test('disconnect before discovery restarts observation rather than crashing',()=>{const r=rig();r.start();r.disconnect();r.run();clean(r,{logs:3,planted:1});});
test('body loss is terminal; a replacement cannot inherit old cleanup authority',()=>{
 const r=rig({height:6});r.start();r.until(()=>r.memory.job.pillar_blocks.length===3);
 r.send('body.gone');r.queue.length=0;const before=cp(r.memory.job.pillar_blocks);
 assert.equal(r.send('job.resume',{pos:r.pos}).actions.length,0);assert.equal(r.memory.retired,true);
 assert.deepEqual(r.memory.job.pillar_blocks,before);
});
test('idle and settled body retirement cannot be bypassed by a new context/job',()=>{
 for(const settled of [false,true]){
  const r=rig();if(settled){r.start();r.run();}
  const context=cp(r.memory.context);r.send('body.gone');
  r.send('forestry.context',context);
  assert.equal(r.send('job.start',{id:'two',kind:'forestry',params:{base}}).actions.length,0);
  assert.equal(r.memory.retired,true);assert.equal(r.memory.available,false);
 }
});
test('settled jobs require fresh context and honor between-job custody revocation',()=>{
 const r=rig({height:6});r.start();r.run();r.send('forestry.custody_lost');
 assert.equal(r.memory.context.scaffoldCustody,false);
 const start={id:'two',kind:'forestry',params:{base}};
 assert.equal(r.send('job.start',start).actions.length,0,'old context cannot admit another job');
 for(let y=64;y<70;y++)r.set({x:0,y,z:0},'minecraft:oak_log');
 r.send('forestry.context',{...r.memory.context,pos:r.pos});r.send('job.start',start);const before=r.mutations.length;r.run();
 assert.equal(r.memory.job.reason,'exclusive-scaffold-custody-required');assert.equal(r.mutations.length,before);
});
test('partial claim-edge scan cannot masquerade as single spruce',()=>{
  const r=rig({species:'spruce'}),blocks=[...r.world.values()].filter(b=>b.pos.x<=0);
  assert.equal(forestryTree(blocks,base,{min:claim.min,max:{...claim.max,x:0}}),null);
});
test('lost second placement receipt cleans first confirmed dirt but retains uncertain obligation',()=>{
  const r=rig({height:6});r.start();r.until(()=>r.mutations.filter(a=>a.kind==='mc.place').length===1);
  r.next(false);r.disconnect();r.run();assert.equal(r.memory.job.reason,'uncertain-placement');
  assert.equal(r.memory.job.pillar_blocks.length,1);assert.equal(r.memory.job.pillar_blocks[0].state,'pending');
  assert.equal(r.world.get('-2,64,0').block,air);assert.equal(r.world.get('-1,64,0').block,dirt);
});
test('classification requires positive observations behind, beside and above the trunk',()=>{
  for(const [options,hidden] of [
    [{},{x:1,y:65,z:0}],
    [{},{x:0,y:67,z:0}],
    [{width:2,species:'spruce'},{x:1,y:64,z:0}],
  ]) {
    const r=rig(options);
    const blocks=[...r.world.values()].filter(b=>key(b.pos)!==key(hidden));
    assert.equal(forestryTree(blocks,base,claim),null);
  }
});

test('bounded discovery merges positive views and detects a marker behind the trunk',()=>{
  for(const marker of [false,true]){
    const hidden={x:1,y:65,z:0};
    const r=rig({visible:(b,pos,phase)=>phase!=='discover'||key(b.pos)!==key(hidden)||pos.x>=3});
    if(marker)r.set(hidden,'minecraft:oak_planks');
    r.start();r.run();
    assert.ok(r.trace.some(a=>a.kind==='mc.goto'));
    if(marker)assert.equal(r.mutations.length,0);else clean(r,{logs:3,planted:1});
  }
});
test('an omitted neighbor in every pre-cut view cannot authorize a dig',()=>{
  const r=rig({visible:(b,pos,phase)=>phase!=='cut-scan'||key(b.pos)!=='1,66,0'});
  r.start();r.run();assert.equal(r.memory.job.reason,'cut-target-not-safe');
  assert.equal(r.mutations.length,0);
});
test('cleanup uncertainty never overwrites an earlier unresolved cut across another reconnect',()=>{
 const r=rig({height:6});r.start();r.until(()=>r.queue[0]?.kind==='mc.dig');
 const cut=r.next(false);r.world.delete(key(cut.payload));r.disconnect();
 r.until(()=>r.memory.job.phase==='cleanup-dig');const removal=r.queue.shift();
 r.send('mc.result',{status:'failed',code:'interrupted'},removal.correlation_id);r.run();
 assert.equal(r.memory.job.status,'needs-help');
 assert.equal(r.memory.job.uncertain.correlation_id,removal.correlation_id);
 assert.deepEqual(r.memory.job.unresolved_effects.map(v=>v.correlation_id),[cut.correlation_id]);
 assert.equal(r.memory.job.unresolved_effects[0].phase,'cut');
 r.disconnect();r.run();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.unresolved_effects[0].correlation_id,cut.correlation_id);
 assert.equal(r.send('job.start',{id:'two',kind:'forestry',params:{base}}).actions.length,0);
});
test('rejected second placement clears the pending entry and cleans the first',()=>{
  const r=rig({height:6,reject:(a,mutations)=>a.kind==='mc.place'&&mutations.length===1});
  r.start();r.run();assert.equal(r.memory.job.status,'needs-help');
  assert.equal(r.memory.job.reason,'occupied');
  assert.deepEqual(r.memory.job.pillar_blocks,[]);
  assert.equal(r.memory.job.uncertain,null);
  assert.equal(r.world.get('-2,64,0').block,air);
});
test('cleanup waits for post-stop position and accepts a supported radius-one descent',()=>{
  const r=rig({height:6,arrival:(p,phase)=>phase==='cleanup-arrival'?{...p,z:1}:p});
  r.start();r.until(()=>r.memory.job.phase==='scaffold-step');
  // The in-flight move happened, but the reducer never got the receipt.
  const cached=r.memory.job.pos;
  r.next(false);
  assert.notDeepEqual(r.pos,cached);
  r.send('job.cancel');
  r.send('mc.state',{pos:cached});
  r.next(true,false);
  assert.equal(r.queue.length,0,'pre-stop position cannot authorize cleanup');
  r.send('mc.state',{pos:r.pos});r.run();
  assert.equal(r.memory.job.status,'cancelled');
  assert.deepEqual(r.memory.job.pillar_blocks,[]);
  assert.ok(r.trace.some(a=>a.kind==='mc.goto'&&a.payload.x===-3&&a.payload.y===64));
});
test('lost cleanup receipt reconciles visible air and never claims matching dirt',()=>{
  for(const replacement of [false,true]){
    const r=rig({height:6});
    r.start();r.until(()=>r.memory.job.phase==='cleanup-dig');
    const a=r.next(false);
    if(replacement){const {x,y,z}=a.payload;r.set({x,y,z},dirt);}
    r.disconnect();r.run();
    if(!replacement)clean(r,{logs:6,planted:1});
    else {
      assert.equal(r.memory.job.reason,'unconfirmed-removal');
      assert.ok(r.memory.job.pillar_blocks.some(b=>b.state==='uncertain-removal'));
      assert.equal(r.mutations.filter(b=>b.kind==='mc.dig'&&key(b.payload)===key(a.payload)).length,1);
    }
  }
});
test('a rejected cleanup dig leaves its ledger but still removes independent confirmed dirt',()=>{
  const r=rig({height:6,reject:a=>a.kind==='mc.dig'&&key(a.payload)==='-1,65,0'});
  r.start();r.run();
  assert.equal(r.memory.job.status,'needs-help');
  assert.equal(r.memory.job.reason,'occupied');
  assert.equal(r.world.get('-2,64,0').block,air);
  assert.deepEqual(r.memory.job.pillar_blocks.map(b=>key(b.pos)),['-1,64,0','-1,65,0']);
});
