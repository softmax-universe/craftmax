// Numeric regression policy: no aggregate can hide a dropped category/task/story.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
export const tiers=['fast','jobs','stories'];
export function validateBaseline(b) {
  assert.equal(b.version,1,'baseline version');
  assert.ok(b.metrics && Object.keys(b.metrics).length,'empty baseline');
  for(const [name,m] of Object.entries(b.metrics)) {
    assert.match(name,/^[a-zA-Z0-9_.-]+$/);
    assert.ok(tiers.includes(m.tier),`${name}: invalid tier`);
    assert.ok(['higher','lower'].includes(m.direction),`${name}: invalid direction`);
    assert.ok(Number.isFinite(m.value)&&Number.isFinite(m.tolerance)&&m.tolerance>=0,`${name}: invalid numeric policy`);
  }
  assert.ok(b.members && typeof b.members==='object','baseline members');
  for(const [name,ids] of Object.entries(b.members)) {
    assert.ok(Array.isArray(ids)&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length,`${name}: invalid membership`);
  }
  return b;
}
export function compare({metrics,members,selected,baseline,base=baseline}) {
  validateBaseline(baseline);validateBaseline(base);
  const failures=[],deltas={};
  const fail=(name,why)=>failures.push(`${name}: ${why}`);
  // A PR may ratchet values but cannot delete/relax established policy or membership.
  for(const [name,old] of Object.entries(base.metrics)) {
    const next=baseline.metrics[name];
    if(!next) {fail(name,'baseline metric removed');continue;}
    if(next.tier!==old.tier||next.direction!==old.direction||next.tolerance!==old.tolerance) fail(name,'baseline policy changed');
    const sign=old.direction==='higher'?1:-1;
    if(sign*(next.value-old.value)<0)fail(name,'baseline weakened');
  }
  for(const [name,ids] of Object.entries(base.members)) {
    for(const id of ids)if(!baseline.members[name]?.includes(id))fail(`${name}.${id}`,'baseline member removed');
  }
  for(const [name,ids] of Object.entries(baseline.members)) {
    if(!Object.hasOwn(members,name)) {fail(name,'missing suite membership');continue;}
    if(!isDeepStrictEqual([...ids].sort(),[...members[name]].sort()))fail(name,'suite membership differs; additions require same-PR baseline update');
  }
  for(const [name,policy] of Object.entries(baseline.metrics)) {
    if(!selected.includes(policy.tier))continue;
    const actual=metrics[name];
    if(!Number.isFinite(actual)) {fail(name,'missing/non-finite score');continue;}
    const sign=policy.direction==='higher'?1:-1;
    deltas[name]={value:actual,baseline:policy.value,delta:actual-policy.value};
    for(const [label,b] of [['base',base],['candidate',baseline]]) {
      const p=b.metrics[name];if(!p)continue;
      if(sign*(actual-p.value)<-p.tolerance)fail(name,`score ${actual} regressed from ${label} ${p.value} (tolerance ${p.tolerance})`);
    }
    if(sign*(actual-policy.value)>0)fail(name,`improved to ${actual}; ratchet baseline in this PR`);
  }
  for(const name of Object.keys(metrics))if(!baseline.metrics[name])fail(name,'unbaselined metric; record it in this PR');
  return {passed:failures.length===0,failures,deltas};
}
export function metric(target,name,value,tier='fast',direction='higher') {
  assert.ok(Number.isFinite(value),`${name}: non-finite measurement`);
  target[name]={value,tier,direction,tolerance:0};
}
