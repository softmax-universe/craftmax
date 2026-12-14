import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HypothesisLedger, HYPOTHESIS_CAPS} from '../memory/hypotheses.js';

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
