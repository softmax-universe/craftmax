import test from 'node:test';
import assert from 'node:assert/strict';
import {jobBranchCases,gradeJobBranch,gradeJobBranches} from '../stories/product-job-branches-contract.mjs';
import {collectJobBranch} from '../stories/product-job-branches.mjs';
// Synthetic observations for mutation testing ONLY, not Paper execution evidence.
function fixture(kind,producer='DirectMindHost',dataClass='minor'){
 const c=jobBranchCases[kind],effects=[{id:'inventory',method:'mc.query',args:{what:'inventory'}}];
 if(c.kind==='mine')effects.push({id:'scan',method:'mc.query',args:{what:'nearest_blocks'}});
 const texts=c.texts.map((text,i)=>{const id=`reply-${i}`,receipt={status:'done',code:'shown',evidence:{shown:text,moderation:'passed'}};return {id,requested:text,receipt,audit:structuredClone(receipt)};});
 if(kind==='clip')effects.unshift({id:'reply-0',method:'mc.reply',args:{text:c.texts[0]}});
 for(let i=0;i<c.digs;i++)effects.push({id:`dig-${i}`,method:'mc.dig',args:kind==='clip'?{x:6+Math.floor(i/4),y:78+Math.floor((i%4)/2),z:i%2,expectedBlock:'minecraft:dirt'}:{x:0,y:78,z:0,expectedBlock:'minecraft:dirt'}});
 if(c.stored)effects.push({id:'store',method:'mc.store',args:{x:-3,y:78,z:0,item:'minecraft:dirt',count:8}});
 if(kind==='haul')effects.push({id:'view',method:'mc.view_container',args:{x:-6,y:78,z:7}});
 if(c.status==='needs-help')effects.push({id:'stop',method:'mc.stop',args:{}});
 for(const [i,text]of c.texts.entries())if(!(kind==='clip'&&i===0))effects.push({id:`reply-${i}`,method:'mc.reply',args:{text}});
 return {case:kind,producer,dataClass,status:c.status,ownerTexts:[...c.texts],witnessTexts:[],limit:128,texts,effects,wireAuditMatched:true,modelCalls:0,
  physical:{worldVerified:true,containersVerified:true,noDrops:true,held:c.held,dug:c.digs,stored:c.stored}};
}
for(const kind of Object.keys(jobBranchCases))for(const dataClass of ['minor','adult'])test(`${kind} ${dataClass} rejects fabricated semantic success`,()=>{
 const e=fixture(kind,'DirectMindHost',dataClass);assert.deepEqual(gradeJobBranch(e),e);
 for(const mutate of [e=>e.producer='fixture',e=>e.dataClass='unknown',e=>e.status='suppressed',e=>e.ownerTexts=[],e=>e.ownerTexts=['I can help with jobs.'],e=>e.witnessTexts=['leak'],e=>e.limit=1,e=>e.texts.pop(),e=>e.texts[0].receipt.evidence.shown='generic',e=>e.texts[0].receipt.evidence.moderation='dropped',e=>e.texts[0].audit.code='dropped',e=>e.effects.push(e.effects[0]),e=>e.effects.push({id:'extra',method:'mc.place',args:{}}),e=>e.effects=e.effects.filter(a=>a.method!=='mc.query'),e=>e.physical.worldVerified=false,e=>e.physical.noDrops=false,e=>e.modelCalls=1,e=>e.wireAuditMatched=false]){
  const bad=structuredClone(e);mutate(bad);assert.throws(()=>gradeJobBranch(bad));
 }
 const detached=gradeJobBranch(e);detached.texts[0].requested='changed';assert.notEqual(e.texts[0].requested,'changed');
});
test('exact case/factory membership and class; no duplicate or reordered cases',()=>{
 const all=['DirectMindHost','MemoryHost'].flatMap(p=>Object.keys(jobBranchCases).map(k=>fixture(k,p)));
 assert.equal(gradeJobBranches(all,'minor').executions.length,12);
 for(const bad of [[],all.slice(1),[...all,all[0]],[...all].reverse()])assert.throws(()=>gradeJobBranches(bad,'minor'));
 assert.throws(()=>gradeJobBranches(all,'adult'));
});
test('clip demands exact proactive cells/storage and help demands actual stop',()=>{
 for(const mutate of [e=>e.effects.find(a=>a.method==='mc.dig').args.x=8,e=>e.effects.find(a=>a.method==='mc.dig').args.expectedBlock='minecraft:stone',e=>e.effects.find(a=>a.method==='mc.store').args.count=7,e=>e.effects.push(e.effects.shift())]){
  const bad=fixture('clip');mutate(bad);assert.throws(()=>gradeJobBranch(bad));
 }
 for(const kind of ['hazard','special','held','build','haul']){const e=fixture(kind);e.effects=e.effects.filter(a=>a.method!=='mc.stop');assert.throws(()=>gradeJobBranch(e));}
 const held=fixture('held');held.physical.held=null;assert.throws(()=>gradeJobBranch(held));
});
test('invalid branch/config and already-aborted input fail before Paper I/O',async()=>{
 await assert.rejects(collectJobBranch('unknown'));await assert.rejects(collectJobBranch('clip',{durable:'true'}));
 await assert.rejects(collectJobBranch('clip',{dataClass:'unknown'}));await assert.rejects(collectJobBranch('clip',{signal:AbortSignal.abort()}));
});
