// Opt-in, fixed host script. No model, autonomous probes or planning authority.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {HypothesisLedger} from '../../minds/memory/hypotheses.js';
import {FixtureAdmission,disposableConsent} from './test/admission.mjs';
import {FixtureLifetime,reserveReport} from './test/lifecycle.mjs';
import {ownedWebSocket} from './test/acquisition.mjs';

const enabled=process.env.CRAFTMAX_HYPOTHESES_PAPER==='1';
test('Paper: fresh blocked-path counterexample retires immediately; explicit replacement validates',
  {skip:!enabled},async t=>{
  // Do not use node:test timeout: it closes hooks before pending I/O drains.
  const lifetime=new FixtureLifetime();
  // This check precedes imports/acquisition of the destructive shared fixture.
  disposableConsent(process.env);
  const {fixture,serverPos,until}=await import('../../driver/conformance/fixture.mjs');
  const {blockViews}=await import('../../driver/conformance/blocks-fixture.mjs');
  const runId=`paper-${randomUUID()}`;
  const reportPath=resolve(process.env.CRAFTMAX_HYPOTHESES_REPORT ?? join(tmpdir(),`${runId}.json`));
  const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
  const report={version:1,runId,kind:'owned-disposable-Paper',outcome:'unknown',steps:[],cleanup:'unknown',
    provenance:{base:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
      paperScript:hash(new URL(import.meta.url)),admission:hash(new URL('./test/admission.mjs',import.meta.url)),
      lifecycle:hash(new URL('./test/lifecycle.mjs',import.meta.url)),
      acquisition:hash(new URL('./test/acquisition.mjs',import.meta.url)),
      installedAdapter:hash(join(process.env.CRAFTMAX_STATE,'paper/plugins/craftmax-adapter.jar'))}};
  mkdirSync(dirname(reportPath),{recursive:true});
  const writeReport=reserveReport(reportPath);
  const save=()=>writeReport(report);
  const root=mkdtempSync(join(tmpdir(),'hypotheses-paper-'));

  let f,gate,ledger,scope,actions=0,wallInserted=false;
  const record=(kind,data)=>{report.steps.push({kind,...data});save();};
  const read=()=>ledger.read({readerId:scope.ownerId,worldId:scope.worldId});
  const reopen=()=>new HypothesisLedger(root,{...scope,enabled:true});
  async function act(op,args={},id=`fixture-${++actions}`){
    assert.ok(actions<=12,'bounded adapter action budget exceeded');
    lifetime.check(); gate.require(scope);
    return lifetime.step(async()=>{
      const response=await f.c.act(op,f.body,args,{id,deadline_s:5});
      // Preserve the drained result even when a deadline rejects its admission.
      record('adapter',{id,op,result:response.result ?? null,error:response.error ? 'rpc_error' : null});
      if(wallInserted && op==='mc.query' && process.env.CRAFTMAX_HYPOTHESES_FAULT==='deadline-after-wall') {
        lifetime.cancel();record('fault',{kind:'deadline-after-wall'});
      }
      return response;
    });
  }
  async function position(x){
    await lifetime.step(()=>f.r.run(`tp ${f.e.uuid} ${x}.5 78 0.5`));
    await lifetime.step(()=>until(async()=>{lifetime.check();return Math.abs((await serverPos(f)).x-(x+.5))<.05;}));
    await lifetime.step(()=>until(()=>{lifetime.check();return Math.abs(f.o.entityByUuid(f.e.uuid)?.position.x-(x+.5))<.15;}));
    return {x,y:78,z:0};
  }
  async function observe(episode,x,expected){
    const coordinate=await position(x);
    const response=await act('mc.query',{what:'clear_path'});
    assert.equal(response.result?.evidence?.clear,expected,JSON.stringify(response));
    gate.issued(response,{requestId:response.id,episode,coordinate},scope);
    return response;
  }
  save();
  try {
    // Bound the WebSocket upgrade too; closeTimeout only bounds shutdown.
    f=await fixture(lifetime,{kind:'golem',WebSocket:ownedWebSocket(lifetime),tls:{handshakeTimeout:10000}});
    lifetime.check();
    scope={ownerId:f.data.owner.player,worldId:runId,body:f.body,claimed:true};
    ledger=new HypothesisLedger(root,{...scope,enabled:true}); gate=new FixtureAdmission(ledger,scope);
    // The enclosing finally removes our wall before fixture() closes its sockets.
    // Its own early-registered teardown handles partial acquisition and dismissal.
    const def=(id,predicted_outcome)=>({id,precondition:'fixture_owner_line',action:'inspect',predicted_outcome});
    ledger.propose({...def('old-route','clear'),authorized:true,chat:'PRIVATE_SENTINEL'});
    assert.equal(read()[0].status,'candidate');
    const one=await observe('before-a',3,true);
    assert.equal(gate.observe('old-route',structuredClone(one),true,scope),false,'foreign receipt object');
    assert.equal(gate.observe('old-route',one,true,scope),true);
    assert.equal(gate.observe('old-route',one,true,scope),false,'duplicate');
    assert.equal(read()[0].status,'candidate');
    const dependent=await observe('before-a',4,true);
    assert.equal(gate.observe('old-route',dependent,true,scope),false,'same episode');
    const two=await observe('before-b',4,true);
    assert.equal(gate.observe('old-route',two,true,scope),true);
    assert.equal(read()[0].status,'verified');
    record('ledger',{rows:read()});
    for(const reader of [{readerId:'p_foreign',worldId:scope.worldId},
        {readerId:scope.ownerId,worldId:'foreign'},{}]) assert.deepEqual(ledger.read(reader),[]);
    for(const bad of [{...scope,ownerId:'p_foreign'},{...scope,worldId:'foreign'},
        {...scope,body:'h_foreign'},{...scope,claimed:false}]) {
      assert.throws(()=>gate.observe('old-route',two,true,bad),/denied/);
    }
    // A verified belief does not grant claim authority at the actual adapter.
    const denied=await act('mc.dig',{x:20,y:78,z:0,expectedBlock:'minecraft:stone'});
    assert.equal(denied.result?.status,'rejected'); assert.equal(denied.result.code,'not_in_claim');
    const stale=await observe('before-edit',3,true);
    gate.changed(); // Host invalidates all pre-edit observations BEFORE mutation.
    await lifetime.step(()=>f.r.run('fill 1 78 -3 1 84 3 stone'));
    await lifetime.step(()=>blockViews(f,{x:1,y:80,z:0},'minecraft:stone'));
    wallInserted=true;
    assert.equal(gate.observe('old-route',stale,true,scope),false,'stale pre-edit evidence');
    const blocked=await observe('after-edit',3,false);
    assert.equal(gate.observe('old-route',blocked,true,scope),true);
    assert.equal(read()[0].status,'retired','one counterexample, immediate retirement');
    assert.equal(reopen().read({readerId:scope.ownerId,worldId:scope.worldId})[0].status,'retired');
    assert.equal(read().length,1,'retirement must not infer a replacement');
    record('retired',{rows:read()});
    ledger.propose(def('updated-route','blocked'));
    assert.equal(read()[1].evidence_count,0);
    const replacementA=await observe('replacement-a',3,false);
    assert.equal(gate.observe('updated-route',replacementA,false,scope),true);
    assert.equal(read()[1].status,'candidate');
    const replacementB=await observe('replacement-b',4,false);
    assert.equal(gate.observe('updated-route',replacementB,false,scope),true);
    assert.equal(read()[1].status,'verified');
    const late=await observe('late',5,false);
    assert.equal(gate.observe('old-route',late,true,scope),false,'retirement terminal');
    assert.throws(()=>ledger.narrow('old-route','other'),/cannot narrow/);
    const stopped=await act('mc.stop'); assert.equal(stopped.result?.status,'done');
    gate.stop();
    const before=read();
    assert.throws(()=>gate.observe('updated-route',late,false,scope),/denied/);
    assert.throws(()=>gate.require(scope),/denied/);
    assert.deepEqual(read(),before);
    // Check persisted positive projection, not only public reads.
    for(const dir of readdirSync(root)) {
      const current=JSON.parse(readFileSync(join(root,dir,'CURRENT'),'utf8'));
      assert.doesNotMatch(readFileSync(join(root,dir,current,'job.json'),'utf8'),/PRIVATE_SENTINEL|authorized|chat/);
    }
    assert.deepEqual(read().map(r=>[r.id,r.status,r.advisory]),
      [['old-route','retired',true],['updated-route','verified',true]]);
    assert.deepEqual(f.c.violations,[]);
    record('final',{rows:read(),actions}); report.outcome='passed';
    t.diagnostic(`physical Paper mutation; ${actions}/12 actions; report ${reportPath}`);
  } catch(error) {
    report.outcome='failed';report.failure=error.message;throw error;
  } finally {
    try {
      if (f?.r) {
        await f.r.run('fill 1 78 -3 1 84 3 air');
        await blockViews(f,{x:1,y:80,z:0},'minecraft:air');
        report.cleanup='wall_removed';
      } else report.cleanup='no_wall_acquired';
    } catch {
      report.cleanup='failed';report.outcome='failed';throw Error('fixture wall cleanup failed');
    } finally {
      // Wall cleanup precedes socket teardown; no outstanding body work remains.
      try {await lifetime.close();}
      catch(error) {report.outcome='failed';report.teardown='failed';throw error;}
      finally {rmSync(root,{recursive:true,force:true});save();}
    }
  }
});
