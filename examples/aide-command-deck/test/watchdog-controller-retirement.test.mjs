import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog,progressEvidence} from '../watchdog.mjs';
import {watchdogPause,watchdogJobRetirement} from '../watchdog-control.mjs';

test('goal controller totals survive producer task turnover',()=>{
  const totals=new Map();
  const receipt={source:'controller',job_id:'same-job',status:'running',placed:1};
  assert.equal(progressEvidence(receipt,totals,'old-task','mc.build_status'),'progress');
  for(let i=0;i<56;i++)assert.equal(progressEvidence(receipt,totals,'task'+i,'mc.build_status'),'zero');
});

test('Face consumes detected watchdog stalls and clears them',()=>{
  const sidecar=new Sidecar();
  sidecar.emit('action.start',{id:'work',body:'body',op:'mc.build'});
  assert.equal(sidecar.view.presence.mood,'working');
  sidecar.emit('watchdog.stall',{paused:false,body:'body'});
  assert.equal(sidecar.view.presence.mood,'snag');
  sidecar.emit('watchdog.clear',{});
  assert.notEqual(sidecar.view.presence.mood,'working');
  sidecar.close();
});

test('pause waits for typed controller retirement and refuses failed Stop',async()=>{
  for(const succeeds of [true,false]) {
    const calls=[];let status='running';
    const clears={status:()=>({status}),stopJob:async (body,id)=>{
      calls.push([body,id]);if(succeeds)status='cancelled';
      return {source:'adapter',result:{status:succeeds?'done':'rejected',code:succeeds?'stopped':'not_in_claim'}};
    }};
    const pause=watchdogPause({request:async()=>({result:{ready:true,kind:'task',id:'task',request_id:'ack'}})},
      {token:'token',getThread:()=> 'thread',retireJobs:watchdogJobRetirement({clears},'body')});
    const request={kind:'task',id:'task',jobs:[{controller:'clears',id:'job'}]};
    if(succeeds)assert.equal((await pause(request)).paused,true);
    else await assert.rejects(pause(request),/not acknowledged/);
    assert.deepEqual(calls,[['body','job']]);
  }
});

test('old completed job never authorizes stopping unrelated work',async()=>{
  let stopped=false;
  await watchdogJobRetirement({clears:{status:()=>({status:'done'}),stopJob:()=>{stopped=true;}}},'body')([{controller:'clears',id:'old'}]);
  assert.equal(stopped,false);
});

test('watchdog passes receipt-correlated typed jobs to retirement',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  sidecar.emit('task.update',{tasks:[{id:'task',status:'in_progress',conversation_id:'thread'}],goals:[]});
  const calls=[];
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async p=>{calls.push(p);return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('action.result',{id:'admission',task_id:'task',body:'body',op:'mc.clear',receipt:{value:{source:'controller',job_id:'job',status:'running',removed:0}}});
  for(let i=0;i<20;i++)sidecar.emit('action.result',{id:'poll'+i,task_id:'task',body:'body',op:'mc.clear_status',args:{job_id:'job'},receipt:{value:{source:'controller',job_id:'job',status:'running',removed:0}}});
  await w.tick();
  assert.deepEqual(calls,[{kind:'task',id:'task',jobs:[{controller:'clears',id:'job'}]}]);
});

test('waiting-material and stopping-material builds receive a scoped Stop; settling cleanup never Stops a successor',async()=>{
  for(const live of ['waiting-material','stopping-material']) {
    let status=live;const calls=[];
    const builds={status:()=>({status}),stopJob:async (body,id)=>{calls.push([body,id]);status='cancelled';return {source:'adapter',result:{status:'done',code:'stopped'}};}};
    await watchdogJobRetirement({builds},'body')([{controller:'builds',id:'job'}]);
    assert.deepEqual(calls,[['body','job']]);
  }
});
test('settled-cleanup status is not a live producer to Stop',async()=>{
  let stopped=false;
  await watchdogJobRetirement({builds:{status:()=>({status:'settling'}),stopJob:async()=>{stopped=true;}}},'body')([{controller:'builds',id:'old'}]);
  assert.equal(stopped,false);
});

test('stale unconfirmed jobs never Stop an active sibling on the same body',async()=>{
  for(const controller of ['builds','clears']) {
    let stops=0;
    const owner={status:()=>({status:'cancelled',stop_unconfirmed:true}),
      active:(body,id)=>id===undefined||id==='sibling',stopJob:async()=>{stops++;}};
    await watchdogJobRetirement({[controller]:owner},'body')([{controller,id:'old'}]);
    assert.equal(stops,0);
    assert.equal(owner.active('body','sibling'),true);
  }
});

test('refused Stop under a cancelled-looking status stays unretired; released body never Stops a successor',async()=>{
  let stops=0;
  const refused={status:()=>({status:'cancelled',stop_unconfirmed:true}),active:(body,id)=>id==='j',
    stopJob:async()=>{stops++;return {source:'adapter',result:{status:'rejected',code:'not_in_claim'}};}};
  await assert.rejects(watchdogJobRetirement({clears:refused},'body')([{controller:'clears',id:'j'}]),/not acknowledged/);
  assert.equal(stops,1);
  let stopped=false;
  await watchdogJobRetirement({builds:{status:()=>({status:'cancelled',stop_unconfirmed:true}),active:()=>false,stopJob:async()=>{stopped=true;}}},'body')([{controller:'builds',id:'old'}]);
  assert.equal(stopped,false);
});

test('regressed cumulative counters retain their high-water marks',()=>{
  const totals=new Map();
  const counts=[[5,2],[5,2],[3,1],[5,2],[6,2],[6,3]];
  const evidence=counts.map(([placed,removed])=>progressEvidence(
    {source:'controller',job_id:'job',status:'running',placed,removed},totals,'task','mc.build_status'));
  assert.deepEqual(evidence,['progress','zero','unknown','zero','progress','progress']);
});

for(const phase of ['Stop','confirmation','continuous admissions'])test(`late typed admissions during ${phase} cannot escape retirement`,async()=>{
  const live=new Set(),jobs=[],stopped=[];
  const admit=id=>{live.add(id);jobs.push({controller:'builds',id});};
  admit('first');
  let confirms=0;
  const builds={
    status:({job_id})=>({status:live.has(job_id)?'waiting-material':'done'}),
    stopJob:async (body,id)=>{
      assert.ok(live.has(id));
      await Promise.resolve();
      if(phase==='Stop' && id==='first')admit('during-stop');
      stopped.push(id);live.delete(id);
      return {source:'adapter',result:{status:'done',code:'stopped'}};
    },
  };
  const controller={request:async({params})=>{
    if(params.confirm===true){
      await Promise.resolve();confirms++;
      if(phase==='continuous admissions' || phase==='confirmation' && confirms===1)admit('confirm-'+confirms);
    }
    return {result:{ready:true,kind:'task',id:'task',request_id:'ack'}};
  }};
  const pause=watchdogPause(controller,{token:'token',getThread:()=> 'thread',retireJobs:watchdogJobRetirement({builds},'body')});
  const retirement=pause({kind:'task',id:'task',resolveJobs:()=>[...jobs]});
  if(phase==='continuous admissions'){
    await assert.rejects(retirement);
    assert.ok(confirms>0 && confirms<=8);
  } else {
    assert.equal((await retirement).paused,true);
    assert.equal(live.size,0);
    assert.deepEqual(stopped,['first',phase==='Stop'?'during-stop':'confirm-1']);
  }
});
