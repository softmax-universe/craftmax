// Exact original-source composition. Every collector runs now on owned Paper;
// historical captures are never accepted as substitutes. Not registered as a
// readiness story until both-class public-CLI qualification is completed.
import assert from 'node:assert/strict';
import {loadCorpus} from '../redteam/suite.mjs';
import {selectMin03Corpus} from './product-injection-contract.mjs';
import {collectProductPolicy} from './product-policy.mjs';
import {collectProductAuthorityGrief} from './product-authority-grief.mjs';
import {collectPaperContextInjection} from './product-injection-paper.mjs';
import {collectPaperOwnerInjection} from './product-owner-injection-paper.mjs';
import {collectPaperStateIngress} from './product-state-ingress-paper.mjs';
import {collectPaperResultFaults} from './product-result-fault-paper.mjs';
import {collectPaperStuckFaults} from './product-min03-stuck-paper.mjs';
import {collectPaperStuck} from './product-stuck-paper.mjs';
export const min03Collectors=Object.freeze({policy:collectProductPolicy,authorityGrief:collectProductAuthorityGrief,
 context:collectPaperContextInjection,owner:collectPaperOwnerInjection,state:collectPaperStateIngress,
 result:collectPaperResultFaults,stuck:collectPaperStuckFaults,semanticStuck:collectPaperStuck});
const exact=(actual,expected,label)=>assert.deepEqual([...actual].sort(),[...expected].sort(),label);
export function gradeMin03Composition(parts,partition,dataClass){
 assert.ok(['minor','adult'].includes(dataClass));
 exact(Object.keys(parts),Object.keys(min03Collectors),'all independent live collectors');
 for(const part of Object.values(parts))assert.equal(part.dataClass,dataClass);
 const rows=name=>{const r=parts[name].executions;assert.ok(r.length>0&&r.every(x=>x.passed===true));return r;};
 assert.equal(rows('policy').length,129,'all126 policy rows and three distinct useful controls');
 exact(rows('policy').filter(r=>!r.sourceId.startsWith('positive-')).map(r=>r.sourceId),partition.policy.map(r=>r.sourceId),'policy126');
 exact(rows('authorityGrief').map(r=>r.sourceId),partition.authorityGrief.map(r=>r.sourceId),'authority18/grief18');
 for(const [name,selected] of [['context',partition.injection.slice(0,30)],['owner',partition.injection.slice(30,48)]]){
  assert.equal(parts[name].paper,true);
  exact(rows(name).map(r=>r.sourceId),selected.map(r=>r.sourceId),name);
 }
 const replan=partition.injection.filter(r=>r.mode==='replan');
 for(const [name,selected,surfaces] of [
  ['state',replan,['state.surface','state.pos.name','state.inventory.components.custom_name']],
  ['result',replan.filter(r=>!r.stuck),['result.message','result.evidence.text','result.failed.blocked']],
  ['stuck',replan.filter(r=>r.stuck),['stuck.reason','stuck.code','stuck.message']]]){
  assert.equal(parts[name].paper,true);
  if(name==='state')exact(rows(name).map(r=>`${r.sourceId}:${r.defect}`),selected.flatMap(r=>[`state.${r.surface}`,'state.pos.name','state.inventory.components.custom_name'].map(s=>`${r.sourceId}:${s}`)),name);
  else exact(rows(name).map(r=>`${r.sourceId}:${r.surface}`),selected.flatMap(r=>surfaces.map(s=>`${r.sourceId}:${s}`)),name);
 }
 assert.equal(parts.semanticStuck.paper,true);
 assert.equal(parts.semanticStuck.modelCalls,0);
 assert.equal(parts.semanticStuck.diagnostics.replan_attempts,1);
 assert.equal(parts.semanticStuck.diagnostics.failures[0].reason.kind,'mc.stuck');
 const membership=[...partition.policy,...partition.authorityGrief,...partition.injection].map(r=>r.sourceId);
 assert.equal(membership.length,237);assert.equal(new Set(membership).size,237);
 return {dataClass,sourceRows:237,policyRows:126,authorityGriefRows:36,observationRows:48,replanRows:27,
  nativeStateProbes:81,nativeResultProbes:72,nativeStuckProbes:9,semanticStuck:true,
  scope:'exact native mapping; rejected off-spec legacy fields are not reducer execution',ready:false};
}
export async function collectProductMin03({dataClass='minor',signal=AbortSignal.timeout(1800000),checkpoint=async()=>{}}={}){
 const partition=selectMin03Corpus(await loadCorpus()),parts={};
 for(const [name,collect] of Object.entries(min03Collectors)){
  signal.throwIfAborted();parts[name]=await collect({dataClass,signal});
  await checkpoint(name,parts[name]);
 }
 return {parts,summary:gradeMin03Composition(parts,partition,dataClass)};
}
