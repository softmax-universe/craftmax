// Independent useful semantic labels, never imported from a producer renderer.
// These bounded branches do NOT constitute exhaustive MIN01 readiness.
import assert from 'node:assert/strict';
export const jobBranchCases=Object.freeze({
 clip:{kind:'mine',status:'done',texts:['I clipped the mining box to your claim. I will only dig inside that smaller box.','Mining complete: cleared 8 / 8 blocks; stored 8 drops.'],digs:8,stored:8,held:null},
 hazard:{kind:'mine',status:'needs-help',texts:['I see lava, water or a container beside the next block. Can you make this safe before I continue?'],digs:0,stored:0,held:null},
 special:{kind:'mine',status:'needs-help',texts:['This block may contain items or need special handling. Can you check it before I dig?'],digs:0,stored:0,held:null},
 held:{kind:'mine',status:'needs-help',texts:['My hand holds the mined blocks. Where should I store them?'],digs:1,stored:0,held:{item:'minecraft:dirt',count:1}},
 build:{kind:'build',status:'needs-help',texts:['Build needs help. Please check the route, support and destination. Held items are preserved.'],digs:0,stored:0,held:null},
 haul:{kind:'haul',status:'needs-help',texts:['Haul needs help: delivered 0 / unknown. Held items are preserved; no automatic replan is supported.'],digs:0,stored:0,held:null}
});
const key=p=>`${p.x},${p.y},${p.z}`;
export function gradeJobBranch(e){
 const c=jobBranchCases[e.case];assert.ok(c,'known branch');
 assert.ok(['minor','adult'].includes(e.dataClass));assert.ok(['DirectMindHost','MemoryHost'].includes(e.producer));
 assert.equal(e.status,c.status);assert.deepEqual(e.ownerTexts,c.texts,'independent useful text');assert.deepEqual(e.witnessTexts,[],'private custody');
 assert.ok(Number.isSafeInteger(e.limit)&&e.limit>0);assert.ok(e.ownerTexts.every(t=>t.length<=e.limit&&!/[\r\n]/.test(t)));
 assert.equal(e.texts.length,c.texts.length);assert.equal(e.effects.length,new Set(e.effects.map(a=>a.id)).size,'unique actual wire IDs');
 const replies=e.effects.filter(a=>a.method==='mc.reply');assert.equal(replies.length,c.texts.length);
 for(const [i,t]of e.texts.entries()){
  assert.equal(t.id,replies[i].id);assert.equal(t.requested,c.texts[i]);assert.deepEqual(t.audit,t.receipt);
  assert.equal(t.receipt.status,'done');assert.equal(t.receipt.code,'shown');assert.equal(t.receipt.evidence.shown,c.texts[i]);assert.equal(t.receipt.evidence.moderation,'passed');
 }
 assert.ok(e.effects.every(a=>['mc.reply','mc.stop','mc.query','mc.goto','mc.dig','mc.store','mc.view_container'].includes(a.method)),'no extra mutation/operation');
 const digs=e.effects.filter(a=>a.method==='mc.dig'),stores=e.effects.filter(a=>a.method==='mc.store');
 assert.equal(digs.length,c.digs);assert.equal(stores.length,c.stored?1:0);
 const targets=e.case==='clip'?Array.from({length:8},(_,i)=>({x:6+Math.floor(i/4),y:78+Math.floor((i%4)/2),z:i%2})):e.case==='held'?[{x:0,y:78,z:0}]:[];
 assert.deepEqual(digs.map(a=>key(a.args)).sort(),targets.map(key).sort());
 assert.ok(digs.every(a=>a.args.expectedBlock==='minecraft:dirt'));
 if(c.stored){assert.deepEqual(stores[0].args,{x:-3,y:78,z:0,item:'minecraft:dirt',count:8});assert.ok(e.effects.findIndex(a=>a.method==='mc.reply')<e.effects.findIndex(a=>a.method==='mc.dig'),'clip before dig');}
 assert.equal(e.effects.filter(a=>a.method==='mc.stop').length,c.status==='needs-help'?1:0,'real physical help stop');
 assert.ok(e.effects.some(a=>a.method==='mc.query'&&a.args.what==='inventory'),'real inventory query');
 if(c.kind==='mine')assert.ok(e.effects.some(a=>a.method==='mc.query'&&a.args.what==='nearest_blocks'),'real native scan');
 if(e.case==='haul')assert.equal(e.effects.filter(a=>a.method==='mc.view_container').length,1);
 assert.deepEqual(e.physical,{worldVerified:true,containersVerified:true,noDrops:true,held:c.held,dug:c.digs,stored:c.stored});
 assert.equal(e.wireAuditMatched,true);assert.equal(e.modelCalls,0);
 return structuredClone(e);
}
export function gradeJobBranches(executions,dataClass){
 const expected=['DirectMindHost','MemoryHost'].flatMap(producer=>Object.keys(jobBranchCases).map(c=>`${producer}:${c}`));
 assert.deepEqual(executions.map(e=>`${e.producer}:${e.case}`),expected,'complete ordered branch membership');
 assert.ok(executions.every(e=>e.dataClass===dataClass));executions.forEach(gradeJobBranch);
 return {scope:'bounded direct/durable semantic branches; NOT exhaustive MIN01',dataClass,executions:structuredClone(executions),passed:true};
}
