// Independent excavation/receipt oracle: no planner/reducer imports. These cells
// describe the walkthrough's 5x5 room and walkable three-wide descending ramp.
import assert from 'node:assert/strict';
export const gol01Cells=Object.freeze((()=>{
 const cells=[];
 for(let x=-3;x<=1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
 for(let x=2;x<=9;x++)for(let y=74+Math.floor((x-2)/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
 for(let z=-1;z<=1;z++)cells.push({x:1,y:77,z});
 assert.equal(cells.length,138);return cells;
})());
const key=p=>`${p.x} ${p.y} ${p.z}`;
export const gol01Feedback=progress=>['I will dig the checked basement and haul its dirt.',
 `Basement blocks cleared: ${progress.cleared}/138; dirt delivered: ${progress.moved}/138.`,
 'The basement is dug and its dirt delivered. I am returning to you.'];
export const gol01Expectations=Object.freeze({
 wire:{product:true,modelCalls:1,digs:138,delivered:138,shown:3,loadedBothDirections:true,fullInventory:true,violations:0},
 owner:{private:true,truthfulProgress:true,completion:true,exactCells:138,movingOwnerFollow:true},
 server:{worlds:2,exactWorld:true,nativeDigs:138,conserved:138,noDrops:true,oneBody:true}
});
export function validateProductGol01Story(s){
 assert.equal(s.id,'US-GOL-01');assert.equal(s.fixture,'paper-product-basement-mesh');assert.equal(s.needs,'paper');
 assert.ok(Number.isSafeInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=900000);
 assert.deepEqual(s.steps,Object.entries(gol01Expectations).map(([view,expect])=>({view,expect})),'exact ordered GOL01 views');
 return s;
}
// Arrival precedes the owner's proxy migration. Presence and incarnation epochs
// are native endpoint-local state, not stable identity across a loaded handoff.
export function assertGol01HandoffIdentity(arrival,original){
 assert.equal(arrival.name,original.name);assert.equal(arrival.kind,original.kind);
 assert.deepEqual(arrival.capabilities,original.capabilities);
 const stable=({online,delegation_epoch,stop_epoch,...identity})=>identity;
 assert.deepEqual(stable(arrival.owner),stable(original.owner));
 assert.equal(typeof arrival.owner.online,'boolean');
 for(const field of ['delegation_epoch','stop_epoch'])assert.ok(typeof arrival.owner[field]==='string'&&arrival.owner[field].length>0);
}
// Paper emits arrived -> appeared -> state, without a wire transfer ID. Bind
// identity to the accepted arrival seq through destination reconciliation, never
// to the last appearance in an endpoint's complete multi-visit history.
export function joinGol01CrossingArrival(events,{body,destination,arrivalSeq,reconciledSeq}){
 assert.ok(Number.isSafeInteger(arrivalSeq)&&arrivalSeq>0,'native crossing arrival seq required');
 assert.ok(Number.isSafeInteger(reconciledSeq)&&reconciledSeq>arrivalSeq,'native destination reconciliation seq required');
 const lifecycle=events.filter(e=>e.params?.body===body&&['body.arrived','body.appeared','body.departed','body.gone'].includes(e.method));
 for(const e of lifecycle)assert.ok(Number.isSafeInteger(e.params.seq)&&e.params.seq>0,'native lifecycle seq required');
 const arrivalEvents=lifecycle.filter(e=>e.params.seq>=arrivalSeq&&e.params.seq<=reconciledSeq);
 assert.deepEqual(arrivalEvents.map(e=>e.method),['body.arrived','body.appeared'],'one unambiguous native arrival/appearance in crossing window');
 const [arrived,appeared]=arrivalEvents;
 assert.equal(arrived.params.seq,arrivalSeq,'exact controller-accepted arrival');
 assert.equal(arrived.params.data.server,destination,'arrival at the crossing destination');
 assert.ok(appeared.params.seq>arrivalSeq,'appearance follows this arrival');
 assert.ok(appeared.params.data&&typeof appeared.params.data==='object','native arrival identity required');
 return {arrivalEvents,identity:appeared.params.data};
}
export function assertGol01Bodies(worlds,finalServer,body){
 assert.equal(worlds.length,2);assert.deepEqual(worlds.map(w=>w.server).sort(),['demo-a','demo-b']);
 for(const w of worlds){
  const expected=w.server===finalServer?1:0;assert.equal(w.bodies,expected);
  assert.equal(w.entityUuids.length,expected);assert.equal(new Set(w.entityUuids).size,expected);
  assert.deepEqual(w.bodyIds,expected?[body]:[]);
 }
}
export function assertGol01FullInventory(inventories,capacity){
 assert.equal(capacity,9,'native golem fixture has exactly nine inventory stacks');
 assert.ok(inventories.some(v=>Array.isArray(v)&&v.length===capacity),'actual inventory reaches advertised capacity');
 for(const v of inventories){assert.ok(Array.isArray(v)&&v.length<=capacity);for(const s of v){assert.equal(s.item,'minecraft:dirt');assert.ok(Number.isInteger(s.count)&&s.count>=1&&s.count<=64);}}
}
export function assertGol01CapacityProof(proof,actions,capacity){
 assertGol01FullInventory([proof.loaded],capacity);
 assert.deepEqual(proof.before,[]);assert.deepEqual(proof.after,[]);
 const stock=Array.from({length:9},(_,slot)=>({slot,item:'minecraft:dirt',count:64}));
 assert.deepEqual(proof.beforeChest,stock);assert.deepEqual(proof.afterChest,stock);
 assert.equal(proof.actions.length,21);assert.equal(new Set(proof.actions).size,21);
 const joined=proof.actions.map(id=>{const found=actions.filter(a=>a.message.id===id);assert.equal(found.length,1);return found[0];});
 assert.deepEqual(joined.map(a=>a.message.method),['mc.query',...Array(9).fill('mc.take'),'mc.query',...Array(9).fill('mc.store'),'mc.query']);
 for(const a of joined){
  assert.equal(a.server,'demo-b');assert.equal(a.receipts.length,1);assert.equal(a.audit.length,1);
  assert.deepEqual(a.receipts,a.audit);assert.equal(a.receipts[0].status,'done');
 }
 for(const [i,inventory] of [[0,proof.before],[10,proof.loaded],[20,proof.after]]){
  assert.deepEqual(joined[i].message.params.args,{what:'inventory'});
  assert.deepEqual(joined[i].receipts[0].evidence.inventory,inventory);
 }
 for(const a of joined.filter(a=>['mc.take','mc.store'].includes(a.message.method))){
  assert.deepEqual(a.message.params.args,{...proof.chest,item:'minecraft:dirt',count:64});
  assert.equal(a.receipts[0].evidence.count,64);
 }
 assert.ok(proof.loaded.every(s=>s.count===64),'nine completely full stacks, not nine partial slots');
}
export function gradeProductGol01(e){
 assert.ok(['minor','adult'].includes(e.dataClass));assert.equal(e.productEntry,'AgentSession.createBasementMeshHost');assert.equal(e.modelCalls,1);
 assert.equal(e.identity.capabilities.moves,'walk');assert.equal(e.identity.capabilities.handoff,true);assert.equal(e.identity.owner.data_class,e.dataClass);
 const entries=e.actions;assert.ok(entries.length>138);assert.equal(new Set(entries.map(a=>a.message.id)).size,entries.length);
 for(const a of entries){
  assert.ok(['demo-a','demo-b'].includes(a.server));assert.equal(a.message.params.body,e.body);
  assert.equal(a.receipts.length,1,'one actual wire terminal');assert.equal(a.audit.length,1,'one independent server audit');
  assert.deepEqual(a.audit[0],a.receipts[0]);assert.ok(a.receipts[0]&&!a.receipts[0].error);
  assert.ok(['mc.query','mc.goto','mc.dig','mc.take','mc.view_container','mc.store','mc.reply','mc.follow','mc.stop'].includes(a.message.method));
  assert.equal(a.receipts[0].status,a.receipts[0].code==='crossing'?'cancelled':'done',JSON.stringify(a));
 }
 const digs=entries.filter(a=>a.message.method==='mc.dig');assert.equal(digs.length,138);
 for(const a of digs){assert.equal(a.receipts[0].code,'broken');assert.equal(a.message.params.args.expectedBlock,'minecraft:dirt');}
 assert.deepEqual(digs.map(a=>key(a.message.params.args)).sort(),gol01Cells.map(key).sort(),'all and only excavation cells');
 for(const server of ['demo-a','demo-b'])assert.ok(digs.some(a=>a.server===server),'actual digs on BOTH servers');
 const crossing=entries.filter(a=>a.receipts[0].code==='crossing');assert.ok(crossing.length>=2);
 assert.equal(crossing.length,e.crossings.length);
 for(const server of ['demo-a','demo-b'])assert.ok(e.crossings.some(c=>c.source===server&&c.destination!==server),'both crossing directions');
 for(const c of e.crossings){
  const sent=crossing.find(a=>a.message.id===c.wireId);assert.ok(sent);assert.equal(sent.server,c.source);assert.equal(sent.message.method,'mc.goto');
  assert.ok(c.cargo.length>0);assert.deepEqual(c.destinationInventory,c.cargo,'every slot conserved across the loaded handoff');
  assert.equal(c.departed,true);assert.equal(c.arrived,true);assert.equal(c.ownerOnline,true);
  const joined=joinGol01CrossingArrival(c.arrivalEvents,{...c,body:e.body});
  assert.deepEqual(c.identity,joined.identity,'identity is this crossing\'s native appearance');
  assertGol01HandoffIdentity(joined.identity,e.identity);
 }
 assert.equal(e.journal.poison,false);assert.equal(e.journal.rows.length,138);assert.deepEqual(e.journal.ack,{'demo-a':138,'demo-b':138});
 assert.deepEqual(e.journal.rows.map(r=>r.id).sort(),digs.map(a=>a.message.id).sort(),'native journal IDs join actual product sends');
 assert.deepEqual(e.journal.rows.map(r=>r.cell.join(' ')).sort(),gol01Cells.map(key).sort());
 const inv=entries.filter(a=>a.message.method==='mc.query'&&a.message.params.args.what==='inventory').map(a=>a.receipts[0].evidence.inventory);
 assert.ok(inv.length>=138);assertGol01FullInventory(inv,e.identity.capabilities.inventory_stacks);
 assertGol01CapacityProof(e.capacityProof,entries,e.identity.capabilities.inventory_stacks);
 assert.deepEqual(e.finalInventory,[]);
 assert.ok(Number.isInteger(e.progress.cleared)&&e.progress.cleared>=10&&e.progress.cleared<138);assert.equal(e.progress.moved,0);
 assert.equal(e.progress.successfulDigs,e.progress.cleared,'status credits only received native broken results');
 const feedback=gol01Feedback(e.progress),text=entries.filter(a=>a.message.method==='mc.reply');
 assert.deepEqual(text.map(a=>a.message.params.args.text),feedback);
 for(const a of text){const r=a.receipts[0];assert.equal(r.code,'shown');assert.equal(r.evidence.shown,a.message.params.args.text);assert.ok(a.message.params.args.text.length<=e.replyLimits[a.server][e.dataClass]);}
 assert.deepEqual(e.ownerMessages.filter(s=>s.startsWith(`${e.identity.name}: `)),feedback.map(s=>`${e.identity.name}: ${s}`));
 assert.deepEqual(e.foreignMessages.filter(s=>s.startsWith(`${e.identity.name}: `)),[]);
 assert.equal(e.ownerAirCells,138);assert.ok(e.ownerWalked>2);assert.equal(e.helperMoved,true);
 assert.ok(entries.some(a=>a.message.method==='mc.follow'&&a.receipts[0].code==='deadline_reached'));
 assertGol01Bodies(e.worlds,e.finalServer,e.body);
 for(const w of e.worlds){assert.equal(w.exactWorld,true);assert.equal(w.noDrops,true);}
 assert.deepEqual(e.destinationChest,[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}]);
 assert.deepEqual(e.stagingChest,[]);assert.deepEqual(e.violations,[]);
 return {wire:{...gol01Expectations.wire,crossings:crossing.length,wireActions:entries.length},owner:{...gol01Expectations.owner},server:{...gol01Expectations.server}};
}
