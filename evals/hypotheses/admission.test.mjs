import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {HypothesisLedger} from '../../minds/memory/hypotheses.js';
import {FixtureAdmission,disposableConsent} from './test/admission.mjs';
const scope={ownerId:'p_owner',worldId:'test-world',body:'h_fixture',claimed:true};
const definition={id:'route',precondition:'fixture_line',action:'inspect',predicted_outcome:'clear'};
const point={x:3,y:78,z:0};
const receipt=(id,clear=true)=>({id,result:{status:'done',code:'queried',evidence:{what:'clear_path',clear}}});

test('test-local current-response admission: duplicates, stale, foreign, failure, Stop and scope',t=>{
  const root=mkdtempSync(join(tmpdir(),'hypothesis-admission-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const ledger=new HypothesisLedger(root,{...scope,enabled:true});
  ledger.propose(definition);
  let now=0;
  const gate=new FixtureAdmission(ledger,scope,{clock:()=>now,maxAgeMs:10});
  const read=()=>ledger.read({readerId:scope.ownerId,worldId:scope.worldId})[0];
  const issue=(id,episode=id,coordinate=point)=>gate.issued(receipt(id),{requestId:id,episode,coordinate},scope);
  const first=issue('one');
  assert.equal(gate.observe('route',structuredClone(first),true,scope),false);
  assert.throws(()=>gate.observe('route',first,true,{...scope,ownerId:'p_other'}),/denied/);
  assert.equal(read().evidence_count,0);
});

test('freshness negatives cannot promote or retire; Stop remains terminal host admission',t=>{
  const root=mkdtempSync(join(tmpdir(),'hypothesis-freshness-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const ledger=new HypothesisLedger(root,{...scope,enabled:true}); ledger.propose(definition);
  let now=0;
  const gate=new FixtureAdmission(ledger,scope,{clock:()=>now,maxAgeMs:10});
  const read=()=>ledger.read({readerId:scope.ownerId,worldId:scope.worldId})[0];
  const issue=(id,episode=id,coordinate=point,clear=true)=>gate.issued(receipt(id,clear),{requestId:id,episode,coordinate},scope);
  const first=issue('one'); assert.equal(gate.observe('route',first,true,scope),true);
  assert.equal(gate.observe('route',first,true,scope),false);
  assert.equal(gate.observe('route',issue('same-episode','one',{...point,x:4}),true,scope),false);
  assert.equal(gate.observe('route',issue('same-coordinate'),true,scope),false);
  const stale=issue('stale','stale',{...point,x:5},false); now=11;
  assert.equal(gate.observe('route',stale,true,scope),false); assert.equal(read().status,'candidate');
  const prior=issue('prior','prior',{...point,x:5},false); gate.changed();
  assert.equal(gate.observe('route',prior,true,scope),false);
  for(const bad of [{...scope,ownerId:'p_other'},{...scope,worldId:'foreign'},
      {...scope,body:'h_other'},{...scope,claimed:false},null]) {
    assert.throws(()=>gate.observe('route',first,true,bad),/denied/);
    assert.throws(()=>gate.issued(receipt('foreign'),{requestId:'foreign',episode:'foreign',coordinate:point},bad),/denied/);
  }
  assert.equal(gate.observe('route',structuredClone(first),true,scope),false);
  for(const bad of [receipt('wrong'),{id:'bad',result:{status:'rejected',code:'not_in_claim'}},
      {id:'bad',result:{status:'done',code:'queried',evidence:{what:'clear_path'}}}]) {
    assert.throws(()=>gate.issued(bad,{requestId:'bad',episode:'bad',coordinate:point},scope),/unusable/);
  }
  const second=issue('two','two',{...point,x:4}); assert.equal(gate.observe('route',second,true,scope),true);
  assert.equal(read().status,'verified');
  const blocked=issue('blocked','blocked',point,false);
  assert.equal(gate.observe('route',blocked,true,scope),true); assert.equal(read().status,'retired');
  assert.equal(gate.observe('route',issue('late','late',{...point,x:5}),true,scope),false);
  const before=read(); gate.stop();
  assert.throws(()=>gate.observe('route',second,true,scope),/denied/);
  assert.throws(()=>issue('after-stop'),/denied/); assert.deepEqual(read(),before);
});

test('consent fails closed before any network or plot acquisition',()=>{
  assert.throws(()=>disposableConsent({}),/consent/);
  const env={CRAFTMAX_HYPOTHESES_PAPER:'1',CRAFTMAX_HYPOTHESES_DISPOSABLE:'YES_RESET_PLOT',
    MC_HOST:'127.0.0.1',CRAFTMAX_STATE:'/owned',ADAPTER_TOKEN_FILE:'/owned/token',
    RCON_PASSWORD:'not-a-secret-fixture',MC_PORT:'1',RCON_PORT:'2',ADAPTER_PORT:'3'};
  assert.doesNotThrow(()=>disposableConsent(env));
  assert.throws(()=>disposableConsent({...env,MC_HOST:'remote'}),/loopback/);
  assert.throws(()=>disposableConsent({...env,CRAFTMAX_CONFIG:'/other'}),/config/);
});
