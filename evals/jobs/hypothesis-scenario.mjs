// Evaluation orchestration only: no planner, runtime admission or second ledger.
import assert from 'node:assert/strict';
import {HypothesisLedger} from '../../minds/memory/hypotheses.js';

export const resourceCells = Object.freeze([
  {x:3,y:80,z:-2}, {x:3,y:80,z:2},
  {x:-3,y:80,z:-2}, {x:-3,y:80,z:2},
].map(Object.freeze));
export const QUERY_BOUND = 5;
const same = (a,b) => a?.x===b.x && a?.y===b.y && a?.z===b.z;
const definition = (id,precondition) => ({id,precondition,action:'inspect',predicted_outcome:'oak_log_visible'});

// Trusted serial host acquires each response after its awaited world arrangement.
// RCON and observer-client readbacks must never enter this evidence path.
export async function qualifyHypotheses({root,scope,query,mutate}) {
  const ledger = new HypothesisLedger(root,scope);
  const read = l => l.read({readerId:scope.ownerId,worldId:scope.worldId});
  const receipts=[], ids=new Set();
  async function observe(episode,coordinate,block) {
    assert.ok(receipts.length<QUERY_BOUND,'query budget exhausted');
    const response = await query();
    assert.equal(typeof response?.id,'string','missing query receipt identity');
    assert.ok(!ids.has(response.id),'replayed query receipt');
    ids.add(response.id);
    assert.equal(response.result?.status,'done','query did not complete');
    assert.equal(response.result.code,'queried');
    assert.equal(response.result.evidence?.what,'nearest_blocks');
    const blocks=response.result.evidence.blocks;
    assert.ok(Array.isArray(blocks),'missing helper observation');
    const matches=blocks.filter(row=>same(row.pos,coordinate));
    assert.equal(matches.length,1,'missing or ambiguous target observation (absence is not evidence)');
    assert.equal(matches[0].block,block,'unexpected observed resource');
    receipts.push(structuredClone(response));
    return {id:response.id,episode,coordinate};
  }
  ledger.propose(definition('old-resource','east_markers'));
  ledger.observe('old-resource',await observe('before-a',resourceCells[0],'minecraft:oak_log'));
  assert.equal(read(ledger)[0].status,'candidate');
  ledger.observe('old-resource',await observe('before-b',resourceCells[1],'minecraft:oak_log'));
  assert.equal(read(ledger)[0].status,'verified');
  await mutate(); // Operator edit is NOT a counterexample until a fresh wire query.
  assert.equal(read(ledger)[0].status,'verified');
  const counterexample=await observe('after-edit',resourceCells[0],'minecraft:stone');
  ledger.observe('old-resource',counterexample,{counterexample:true});
  assert.equal(read(ledger)[0].status,'retired');
  assert.equal(read(ledger).length,1,'retirement must not infer a replacement');
  ledger.propose(definition('replacement-resource','west_markers'));
  const evidence=[];
  for (const [index,episode] of [[2,'after-a'],[3,'after-b']]) {
    evidence.push(await observe(episode,resourceCells[index],'minecraft:oak_log'));
    ledger.observe('replacement-resource',evidence.at(-1));
    assert.equal(read(ledger)[1].status,index===2?'candidate':'verified');
  }
  const reopened=new HypothesisLedger(root,scope), rows=read(reopened);
  assert.deepEqual(rows.map(r=>[r.id,r.status,r.advisory]),
    [['old-resource','retired',true],['replacement-resource','verified',true]]);
  assert.deepEqual(rows[0].counterexamples,[counterexample]);
  assert.deepEqual(rows[1].evidence,evidence);
  assert.equal(rows[0].evidence_count,2);
  assert.equal(rows[1].evidence_count,2);
  assert.equal(reopened.observe('old-resource',evidence[0]),false,'retirement survives reopen');
  assert.deepEqual(reopened.read({readerId:'p_foreign',worldId:scope.worldId}),[]);
  assert.deepEqual(reopened.read({readerId:scope.ownerId,worldId:'foreign-world'}),[]);
  assert.equal(receipts.length,QUERY_BOUND);
  return {rows,receipts,queries:receipts.length,modelRequests:0};
}
