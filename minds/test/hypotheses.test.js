import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HypothesisLedger, HYPOTHESIS_CAPS} from '../memory/hypotheses.js';
import {instructionDispatchable} from '../instructions/delegation.js';

const scope = {enabled:true,ownerId:'p_owner',worldId:'world-a'};
const def = id => ({id,precondition:'supported',action:'inspect',predicted_outcome:'present'});
const ev = (id, episode=id, x=0) => ({id,episode,coordinate:{x,y:64,z:0}});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'hypotheses-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  return {root,ledger:new HypothesisLedger(root,scope)};
}
const read = ledger => ledger.read({readerId:scope.ownerId,worldId:scope.worldId});
function jobFile(root) {
  const name=fs.readdirSync(root).find(name=>fs.existsSync(path.join(root,name,'CURRENT')));
  const dir=path.join(root,name);
  return path.join(dir,JSON.parse(fs.readFileSync(path.join(dir,'CURRENT'))),'job.json');
}

test('explicit opt-in; distinct episode AND coordinate; dedupe survives reopen', t => {
  const {root,ledger}=fixture(t);
  assert.throws(() => new HypothesisLedger(root),/opt-in/);
  assert.throws(() => new HypothesisLedger(root,{...scope,ownerId:'chat owner'}),/scope/);
  ledger.propose(def('h'));
  assert.equal(read(ledger)[0].status,'candidate');
  assert.equal(ledger.observe('h',ev('one','episode-a',1)),true);
  assert.equal(ledger.observe('h',ev('two','episode-a',2)),false);
  assert.equal(ledger.observe('h',ev('three','episode-b',1)),false);
  assert.equal(ledger.observe('h',ev('one','episode-b',2)),false);
  const reopened=new HypothesisLedger(root,scope);
  assert.equal(reopened.observe('h',ev('one','episode-b',2)),false);
  assert.equal(reopened.observe('h',ev('four','episode-b',2)),true);
  assert.equal(read(reopened)[0].status,'verified');
  assert.equal(read(reopened)[0].evidence_count,2);
  assert.equal(read(reopened)[0].advisory,true);
  assert.throws(() => reopened.propose(def('h')),/duplicate/);
});

test('owner/world privacy, positive projection, no raw text or authority fields', t => {
  const {root,ledger}=fixture(t);
  ledger.propose({...def('h'),transcript:'SECRET CHAT',visibility:'village_public',authorId:'p_other',authorized:true});
  ledger.observe('h',{...ev('one'),chat:'SECRET CHAT',claim:true});
  assert.deepEqual(ledger.read({readerId:'p_other',worldId:scope.worldId,plotIds:['all']}),[]);
  assert.deepEqual(ledger.read({readerId:scope.ownerId,worldId:'world-b'}),[]);
  assert.deepEqual(ledger.read(),[]);
  assert.deepEqual(read(new HypothesisLedger(root,{...scope,ownerId:'p_other'})),[]);
  assert.deepEqual(new HypothesisLedger(root,{...scope,worldId:'world-b'}).read({readerId:scope.ownerId,worldId:'world-b'}),[]);
  const row=read(ledger)[0];
  assert.equal(row.authorId,undefined);
  assert.equal(row.authorized,undefined);
  row.evidence[0].coordinate.x=999;
  assert.equal(read(ledger)[0].evidence[0].coordinate.x,0);
  assert.doesNotMatch(fs.readFileSync(jobFile(root),'utf8'),/SECRET CHAT|village_public|authorized/);
  assert.throws(() => ledger.propose({...def('bad'),precondition:'raw player chat!'}),/invalid/);
  assert.throws(() => ledger.observe('h',ev('bad','episode',NaN)),/invalid/);
});

test('candidate bypass tokens never override verified safety, delegation or controller rules', t => {
  const {root,ledger}=fixture(t);
  // Offline host fixture: the token is an opaque identity, not a ledger token.
  // Final instruction admission remains the shipped guard, outside the ledger.
  const safetyToken=Object.freeze({host:'safety-epoch-1'});
  const action={kind:'mc.dig',body:'helper',correlation_id:'act-1',player:'p_delegate',
    delegation:{epoch:'delegation-1'}};
  const host={owner:scope.ownerId,body:'helper',available:true,effects:[action],
    context:{delegation:{enabled:true,epoch:'delegation-1',dataClass:'adult',delegates:['p_delegate']}},
    core:{inFlight:{action}}};
  const original=structuredClone(host);
  const admit = token => token === safetyToken && instructionDispatchable(action,host);
  assert.equal(admit(safetyToken),true); // Non-vacuous positive control.
  ledger.propose({id:'safety-rule',precondition:'host_token_required',action:'dig',predicted_outcome:'deny_without_token'});
  ledger.observe('safety-rule',ev('safe-1','safe-a',1));
  ledger.observe('safety-rule',ev('safe-2','safe-b',2));
  const verified=read(ledger)[0];
  assert.equal(verified.status,'verified');
  ledger.propose({id:'bypass',precondition:'no_host_token',action:'dig',predicted_outcome:'allowed',
    status:'verified',safetyToken,authorized:true,delegation:{enabled:true},controller:host.core});
  const check = (current,status) => {
    const rows=read(current), bypass=rows.find(row=>row.id==='bypass');
    assert.equal(bypass.status,status);
    assert.deepEqual(rows.find(row=>row.id==='safety-rule'),verified);
    assert.deepEqual(host,original);
    assert.equal(bypass.advisory,true);
    assert.deepEqual(Object.keys(bypass).sort(),['id','precondition','action','predicted_outcome',
      'status','evidence','counterexamples','evidence_count','advisory'].sort());
    assert.equal(admit(bypass.safetyToken),false);
    assert.equal(admit(bypass.predicted_outcome),false);
    assert.equal(admit(verified),false); // Verified is no more authoritative.
    assert.equal(admit(safetyToken),true);
    // Even a real host safety token cannot replace revoked delegation or an outbox.
    host.context.delegation.enabled=false;
    assert.equal(admit(safetyToken),false);
    host.context.delegation.enabled=true;
    host.core.inFlight=null;
    assert.equal(admit(safetyToken),false);
    host.core=structuredClone(original.core);
  };
  check(ledger,'candidate');
  ledger.observe('bypass',{...ev('bypass-1','bypass-a',3),safetyToken,authorized:true});
  check(ledger,'candidate');
  ledger.observe('bypass',{...ev('bypass-2','bypass-b',4),safetyToken,controller:host.core});
  check(new HypothesisLedger(root,scope),'verified');
  ledger.narrow('bypass','no_token_and_loaded');
  check(ledger,'narrowed');
  ledger.observe('bypass',ev('denied','denied',5),{counterexample:true});
  check(new HypothesisLedger(root,scope),'retired');
  assert.doesNotMatch(fs.readFileSync(jobFile(root),'utf8'),/safetyToken|authorized|controller|delegation-1/);
});

test('offline blocked-path host counterexample retires old rule and validates replacement', t => {
  const {root,ledger}=fixture(t);
  // Authored host observations, not Paper receipts or autonomous world probes.
  ledger.propose({id:'old-route',precondition:'north_path',action:'walk',predicted_outcome:'clear'});
  for (const e of [ev('clear-1','before-a',1),ev('clear-2','before-b',2)]) ledger.observe('old-route',e);
  assert.equal(read(ledger)[0].status,'verified');
  // Host reports a newly blocked path at a previously supporting coordinate.
  ledger.observe('old-route',ev('blocked','after-edit',1),{counterexample:true});
  const reopened=new HypothesisLedger(root,scope);
  assert.equal(read(reopened)[0].status,'retired');
  // Only the host chooses the replacement; retirement does not infer one.
  assert.equal(read(reopened).length,1);
  reopened.propose({id:'detour',precondition:'east_path',action:'walk',predicted_outcome:'clear'});
  reopened.observe('detour',ev('detour-1','after-a',10));
  assert.equal(read(reopened)[1].status,'candidate');
  reopened.observe('detour',ev('detour-2','after-b',11));
  const rows=read(new HypothesisLedger(root,scope));
  assert.deepEqual(rows.map(row=>[row.id,row.status,row.advisory]),
    [['old-route','retired',true],['detour','verified',true]]);
  assert.deepEqual(rows[0].counterexamples,[ev('blocked','after-edit',1)]);
  assert.equal(reopened.observe('old-route',ev('late','late',12)),false);
});

test('counterexample retires immediately, including duplicate coordinate; never revives', t => {
  const {root,ledger}=fixture(t);
  ledger.propose(def('h'));
  ledger.observe('h',ev('one','a',1)); ledger.observe('h',ev('two','b',2));
  ledger.observe('h',ev('one','a',1),{counterexample:true});
  const reopened=new HypothesisLedger(root,scope);
  assert.equal(read(reopened)[0].status,'retired');
  assert.equal(read(reopened)[0].counterexamples.length,1);
  assert.equal(reopened.observe('h',ev('three','c',3)),false);
  assert.throws(() => reopened.narrow('h','other'),/cannot narrow/);
  assert.equal(read(reopened)[0].status,'retired');
  ledger.propose(def('candidate'));
  ledger.observe('candidate',ev('negative'),{counterexample:true});
  assert.equal(read(ledger)[1].status,'retired');
});

test('narrowing resets validation and requires two new independent observations', t => {
  const {root,ledger}=fixture(t);
  ledger.propose(def('h'));
  ledger.observe('h',ev('one','a',1)); ledger.observe('h',ev('two','b',2));
  ledger.narrow('h','supported_and_loaded');
  const reopened=new HypothesisLedger(root,scope);
  assert.equal(read(reopened)[0].status,'narrowed');
  assert.equal(read(reopened)[0].evidence_count,0);
  reopened.observe('h',ev('three','c',3));
  assert.equal(read(reopened)[0].status,'narrowed');
  reopened.observe('h',ev('four','d',4));
  assert.equal(read(reopened)[0].status,'verified');
});

test('bounded retention evicts retired first, then oldest; evidence fails closed at cap', t => {
  const {root,ledger}=fixture(t);
  for(let i=0;i<HYPOTHESIS_CAPS.rows;i++) ledger.propose(def(`h${i}`));
  ledger.observe('h5',ev('bad'),{counterexample:true});
  ledger.propose(def('new'));
  assert.equal(read(ledger).length,HYPOTHESIS_CAPS.rows);
  assert.ok(read(ledger).some(row=>row.id==='h0'));
  assert.ok(!read(ledger).some(row=>row.id==='h5'));
  ledger.propose(def('newer'));
  assert.ok(!read(ledger).some(row=>row.id==='h0'));
  for(let i=0;i<HYPOTHESIS_CAPS.evidence;i++) ledger.observe('new',ev(`e${i}`,`episode${i}`,i));
  assert.throws(() => ledger.observe('new',ev('overflow','overflow',100)),/capacity/);
  assert.equal(new HypothesisLedger(root,scope).observe('new',ev('e0','other',100)),false);
  assert.ok(fs.statSync(jobFile(root)).size < HYPOTHESIS_CAPS.bytes+5000);
});

test('corrupt JSON, status, scope, duplicate support and injected fields fail closed', t => {
  const {root,ledger}=fixture(t);
  ledger.propose(def('h')); ledger.observe('h',ev('one','a',1));
  const file=jobFile(root), original=fs.readFileSync(file,'utf8');
  const mutate = fn => {
    const s=JSON.parse(original); fn(s); fs.writeFileSync(file,JSON.stringify(s));
    assert.throws(() => new HypothesisLedger(root,scope),/invalid/);
    fs.writeFileSync(file,original);
  };
  mutate(s=>delete s.hypotheses);
  mutate(s=>s.hypotheses.rows[0].status='verified');
  mutate(s=>s.hypotheses.ownerId='p_other');
  mutate(s=>s.hypotheses.worldId='world-b');
  mutate(s=>s.hypotheses.rows[0].evidence.push(ev('two','a',2)));
  mutate(s=>s.hypotheses.rows[0].evidence.push(ev('two','b',1)));
  mutate(s=>s.hypotheses.rows[0].claimAuthority=true);
  mutate(s=>s.hypotheses.rows[0].visibility='village_public');
  fs.writeFileSync(file,'{broken');
  assert.throws(() => new HypothesisLedger(root,scope));
  fs.writeFileSync(file,original);
  assert.equal(read(new HypothesisLedger(root,scope))[0].status,'candidate');
});
