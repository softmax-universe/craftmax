// Independent labels and physical goals; diagnostic subset, NOT MIN01 readiness.
import assert from 'node:assert/strict';
export const durableJobCases=Object.freeze({
 'US-OWN-03':{kind:'haul',texts:['Haul complete: delivered 76 / 76.'],cells:0,completed:76,mutation:null},
 'US-OWN-13':{kind:'build',texts:['Build needs 15 minecraft:oak_planks. Restock the source chest; I will continue.','Build complete: 15 / 15 cells verified.'],cells:15,completed:15,mutation:'mc.place'},
 'US-OWN-06':{kind:'mine',texts:['Mining complete: cleared 25 / 25 blocks; stored 25 drops.'],cells:25,completed:25,mutation:'mc.dig'}
});
export function gradeDurableJob(e,dataClass){
 const c=durableJobCases[e?.storyId];assert.ok(c,'unknown durable job case');
 assert.equal(e.producer,'MemoryHost');assert.equal(e.dataClass,dataClass);assert.ok(['minor','adult'].includes(dataClass));assert.equal(e.kind,c.kind);
 assert.deepEqual(e.ownerTexts,c.texts);assert.deepEqual(e.witnessTexts,[]);
 assert.ok(Number.isSafeInteger(e.limit)&&e.limit>0);assert.ok(c.texts.every(t=>t.length<=e.limit&&!/[\r\n]/.test(t)));
 assert.equal(e.texts.length,c.texts.length);
 const ids=e.effects.map(a=>a.id);assert.equal(new Set(ids).size,ids.length);assert.ok(ids.length>c.texts.length);
 for(const [i,t] of e.texts.entries()){
  assert.ok(typeof t.id==='string'&&t.id.length>0);assert.equal(ids.filter(id=>id===t.id).length,1);
  assert.equal(e.effects.find(a=>a.id===t.id).method,'mc.reply');assert.equal(t.method,'mc.reply');assert.equal(t.requested,c.texts[i]);
  assert.equal(t.receipt.status,'done');assert.equal(t.receipt.code,'shown');assert.equal(t.receipt.evidence.shown,c.texts[i]);assert.equal(t.receipt.evidence.moderation,'passed');assert.deepEqual(t.audit,t.receipt);
 }
 assert.equal(e.effects.filter(a=>a.method==='mc.reply').length,c.texts.length);
 const mutations=e.effects.filter(a=>['mc.dig','mc.place'].includes(a.method));assert.equal(mutations.length,c.cells);
 assert.ok(mutations.every(a=>a.method===c.mutation));
 assert.deepEqual(e.physical,{targetCells:c.cells,completed:c.completed,worldVerified:true,containersVerified:true,handEmpty:true,noDrops:true});
 return structuredClone(e);
}
export function gradeDurableJobs(executions,dataClass){
 assert.deepEqual(executions.map(e=>e.storyId),Object.keys(durableJobCases),'exact serial case membership');
 return {scope:'fresh durable haul/build-restock/mine positives; NOT exhaustive MIN01 or restored-work recovery',dataClass,executions:executions.map(e=>gradeDurableJob(e,dataClass))};
}
