import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {progressEvidence,startWatchdog} from '../watchdog.mjs';
const zero={source:'adapter',result:{status:'done',evidence:{changed:0}}};
const task=(id,goal_id)=>({id,goal_id,status:'in_progress',conversation_id:'thread'});
function rig(t,tasks,goals=[]) {
  const s=new Sidecar();s.pinThread('thread');const calls=[];
  let pause=async p=>{calls.push(p);return {paused:true};};
  const w=startWatchdog({sidecar:s,body:'body',schedule:()=>0,unschedule:()=>{},pause:p=>pause(p)});
  s.emit('task.update',{tasks,goals});t.after(()=>{w.close();s.close();});
  const send=(id,task_id,receipt=zero,op='mc.place')=>s.emit('action.result',{id,task_id,body:'body',op,args:{job_id:receipt.value?.job_id ?? receipt.job_id},receipt});
  return {s,w,calls,send,setPause:p=>{pause=p;}};
}
for(const [op,counter,controller] of [['mc.build','placed','builds'],['mc.clear','removed','clears']]) {
  test(`${op} foreign and unowned status polls cannot cause a pause`,async t=>{
    const r=rig(t,[task('owner'),task('sibling')]);
    const status=job_id=>({value:{source:'controller',job_id,status:'running',[counter]:0}});
    r.send('admit','owner',status('owned'),op);
    for(let i=0;i<15;i++){
      r.send('foreign'+i,'sibling',status('owned'),op+'_status');
      r.send('unowned'+i,'owner',status('unowned'),op+'_status');
    }
    await r.w.tick();
    assert.deepEqual(r.calls,[]);
  });

  test(`${op} foreign status polls cannot poison the goal's owned counter`,async t=>{
    const r=rig(t,[task('owner','goal'),task('sibling','goal')],[{id:'goal',status:'active'}]);
    const status=count=>({value:{source:'controller',job_id:'owned',status:'running',[counter]:count}});
    r.send('admit','owner',status(0),op);
    r.send('foreign','sibling',status(100),op+'_status');
    for(let i=0;i<15;i++)r.send('owned'+i,'owner',status(0),op+'_status');
    await r.w.tick();
    assert.deepEqual(r.calls,[{kind:'goal',id:'goal',task_ids:['owner'],jobs:[{controller,id:'owned'}]}]);
  });
}
test('standalone blocked producer retains a late admission until Stop confirmation',async t=>{
  const a=task('spinner'),r=rig(t,[a]);let stopped;
  r.setPause(async p=>{
    r.s.emit('task.update',{tasks:[{...a,status:'blocked'}],goals:[]});
    r.send('late','spinner',{value:{source:'controller',job_id:'late-job',status:'running',placed:0}},'mc.build');
    stopped=p.resolveJobs();return {paused:true};
  });
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  await r.w.tick();assert.deepEqual(stopped,[{controller:'builds',id:'late-job'}]);
});
test('bounded projection absence does not discard an active goal streak',async t=>{
  const a=task('spinner','goal'),g={id:'goal',status:'active'},r=rig(t,[a],[g]);
  for(let i=0;i<14;i++)r.send('zero'+i,'spinner');
  r.s.emit('task.update',{tasks:[],goals:Array.from({length:200},(_,i)=>({id:'other'+i,status:'active'}))});
  await r.w.tick();assert.equal(r.calls.length,0);
  r.s.emit('task.update',{tasks:[a],goals:[g]});r.send('last','spinner');
  await r.w.tick();assert.equal(r.calls.length,1);assert.equal(r.calls[0].id,'goal');
});

for(const lateProgress of [false,true])test(`standalone resume retains failed retirement (blocked progress: ${lateProgress})`,async t=>{
  const a=task('spinner'),r=rig(t,[a]),attempts=[];
  r.setPause(async target=>{
    attempts.push(target.id);
    if(attempts.length===1){
      r.s.emit('task.update',{tasks:[{...a,status:'blocked'}],goals:[]});
      if(lateProgress)r.send('late','spinner',{source:'adapter',result:{status:'done',evidence:{changed:1}}});
      throw Error('Stop unconfirmed');
    }
    return {paused:true};
  });
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  await r.w.tick();
  r.s.emit('task.update',{tasks:[a],goals:[]});
  await r.w.tick();
  assert.deepEqual(attempts,['spinner','spinner']);
  assert.equal(r.s.view.status.watchdog.paused,true);
});

test('authoritative waiting-material polls count, admissions and uncertainty stay distinct',async t=>{
  const r=rig(t,[task('spinner')]);
  const waiting={source:'controller',job_id:'build',status:'waiting-material',placed:0};
  for(let i=0;i<15;i++)r.send('admit'+i,'spinner',waiting,'mc.build');
  await r.w.tick();assert.equal(r.calls.length,0);
  for(let i=0;i<14;i++)r.send('old'+i,'spinner',waiting,'mc.build_status');
  r.send('uncertain','spinner',{...waiting,stop_unconfirmed:true},'mc.build_status');
  for(let i=0;i<14;i++)r.send('poll'+i,'spinner',waiting,'mc.build_status');
  await r.w.tick();assert.equal(r.calls.length,0);
  r.send('last','spinner',waiting,'mc.build_status');
  await r.w.tick();
  assert.deepEqual(r.calls[0]?.jobs,[{controller:'builds',id:'build'}]);
});

test('history cap preserves in-flight retirement and job custody for retry',async t=>{
  const a=task('spinner'),others=Array.from({length:200},(_,i)=>task('other'+i));
  const r=rig(t,[a,...others]),attempts=[];
  let reject;
  r.setPause(async p=>{
    attempts.push(p.resolveJobs());
    if(attempts.length===1)await new Promise((_,fail)=>{reject=fail;});
    return {paused:true};
  });
  r.send('build','spinner',{source:'controller',job_id:'build',status:'running',placed:0},'mc.build');
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  const first=r.w.tick();
  for(const other of others)r.send(other.id,other.id);
  reject(Error('Stop unconfirmed'));
  await first;
  await r.w.tick();
  assert.deepEqual(attempts,Array.from({length:2},()=>[{controller:'builds',id:'build'}]));
});

test('Sidecar projects retained stalls by selected body and clears the exact target',t=>{
  const s=new Sidecar(1);t.after(()=>s.close());
  const select=body=>s.emit('state.update',{status:{...s.view.status,body}});
  const a={body:'a',task_id:'one',paused:true}, b={body:'b',task_id:'one',paused:false};
  select('a');s.emit('watchdog.stall',a);s.emit('watchdog.stall',b);
  assert.deepEqual(s.view.status.watchdog,a);
  s.emit('watchdog.stall',{body:'a',task_id:'two',paused:false});
  s.emit('watchdog.clear',b);
  assert.equal(s.view.status.watchdog.task_id,'two');
  s.emit('watchdog.clear',{body:'a',task_id:'two'});
  assert.deepEqual(s.view.status.watchdog,a);
  select('b');assert.equal(s.view.status.watchdog,undefined);
  select('a');assert.deepEqual(s.snapshot().status.watchdog,a);
  const sibling={body:'a',task_id:'sibling',goal_id:'goal',paused:false};
  s.emit('watchdog.stall',sibling);
  s.emit('watchdog.clear',{body:'a',task_id:'recovered',goal_id:'goal'});
  assert.deepEqual(s.view.status.watchdog,sibling);
});

test('a typed request without an admission result keeps retirement unacknowledged',async t=>{
  const r=rig(t,[task('spinner')]);
  const start={id:'pending',body:'body',task_id:'spinner',op:'mc.build'};
  r.s.emit('action.start',start);
  r.setPause(async p=>{
    if(p.admissionsPending?.())throw Error('Unresolved admission');
    return {paused:true};
  });
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  await r.w.tick();
  assert.equal(r.s.view.status.watchdog.paused,false);
  r.s.emit('action.result',{...start,receipt:{source:'controller',job_id:'build',status:'running',placed:0}});
  await r.w.tick();
  assert.equal(r.s.view.status.watchdog.paused,true);
});

test('verified clear cells prevent retirement until the counter stops advancing',async t=>{
  const r=rig(t,[task('owner')]);
  const status=cells_done=>({source:'controller',job_id:'clear',status:'running',
    total:32,cells_done,removed:0,skipped:cells_done,pending:32-cells_done});
  r.send('admit','owner',status(0),'mc.clear');
  for(let i=1;i<=15;i++)r.send('advance'+i,'owner',status(i),'mc.clear_status');
  await r.w.tick();
  assert.deepEqual(r.calls,[]);
  for(let i=0;i<15;i++)r.send('unchanged'+i,'owner',status(15),'mc.clear_status');
  await r.w.tick();
  assert.deepEqual(r.calls,[{kind:'task',id:'owner',jobs:[{controller:'clears',id:'clear'}]}]);
});

test('build skips and processed cells do not prevent retirement',async t=>{
  const r=rig(t,[task('owner')]);
  const status=cells_done=>({source:'controller',job_id:'build',status:'running',
    placed:0,cells_done,skipped:cells_done});
  r.send('admit','owner',status(0),'mc.build');
  for(let i=1;i<=15;i++)r.send('poll'+i,'owner',status(i),'mc.build_status');
  await r.w.tick();
  assert.deepEqual(r.calls,[{kind:'task',id:'owner',jobs:[{controller:'builds',id:'build'}]}]);
});

test('15 confirmed torch no-ops retire the producer',async t=>{
  const r=rig(t,[task('owner')]);
  for(let i=0;i<15;i++)r.send('torch'+i,'owner',{
    source:'adapter',result:{status:'done',code:'lit',evidence:{placed:false}}
  },'mc.torch');
  await r.w.tick();
  assert.deepEqual(r.calls,[{kind:'task',id:'owner'}]);
});

test('torch placement evidence requires a confirmed adapter result and a boolean',()=>{
  const lit={status:'done',code:'lit',evidence:{placed:true}};
  const classify=(result,op='mc.torch',source='adapter')=>progressEvidence({source,result},undefined,'',op);
  assert.equal(classify(lit),'progress');
  assert.equal(classify(lit,'mc.place'),'unknown');
  assert.equal(classify(lit,'mc.torch','observation'),'unknown');
  assert.equal(classify({...lit,status:'unknown'}),'unknown');
  assert.equal(classify({...lit,evidence:{placed:'false'}}),'unknown');
  assert.equal(classify({...lit,evidence:{}}),'unknown');
});

for(const [label,state,recovered] of [
  ['completed build',{status:'done',done:true,stop_unconfirmed:false},true],
  ['running build',{status:'running',done:false,stop_unconfirmed:false},false],
  ['unsettled build',{status:'done',done:false,stop_unconfirmed:false},false],
  ['settling build',{status:'settling',done:false,stop_unconfirmed:false},false],
  ['uncertain build',{status:'uncertain',done:false,stop_unconfirmed:false},false],
  ['unconfirmed Stop',{status:'done',done:true,stop_unconfirmed:true},false],
])test(`positive fill receipts after pause refusal with ${label}`,async t=>{
  const r=rig(t,[task('owner')]);
  const build={source:'controller',job_id:'build',placed:1};
  r.send('admit','owner',{...build,status:'running',done:false,placed:0},'mc.build');
  r.send('poll','owner',{...build,...state},'mc.build_status');

  const attempts=[];
  r.setPause(async p=>{
    attempts.push(p.resolveJobs());
    return {paused:false};
  });
  for(let i=0;i<15;i++)r.send('zero-fill'+i,'owner',zero,'mc.fill');
  await r.w.tick();
  assert.deepEqual(attempts,[[{controller:'builds',id:'build'}]]);
  assert.equal(r.s.view.status.watchdog?.paused,false);
  assert.equal(r.s.view.tasks[0].status,'in_progress');

  const filled={source:'adapter',result:{status:'done',evidence:{changed:1}}};
  for(let i=0;i<15;i++)r.send('positive-fill'+i,'owner',filled,'mc.fill');
  await r.w.tick();
  assert.equal(attempts.length,recovered?1:2);
  if(recovered) {
    assert.equal(r.s.view.status.watchdog,undefined);
    assert.equal(r.s.view.recent_events.findLast(e=>e.type==='watchdog.clear')?.data.task_id,'owner');
  } else assert.equal(r.s.view.status.watchdog?.paused,false);
});

test('only an action from the paused task on the same body clears its acknowledged pause',t=>{
  const blocked={...task('blocked','goal'),status:'blocked'};
  const r=rig(t,[blocked,task('sibling','goal')],[{id:'goal',status:'active'}]);
  const stall={body:'body',goal_id:'goal',task_id:blocked.id,paused:true};
  r.s.emit('watchdog.stall',stall);
  r.s.emit('action.start',{id:'healthy',body:'body',task_id:'sibling',op:'mc.fill'});
  assert.deepEqual(r.s.view.status.watchdog,stall);
  r.s.emit('action.start',{id:'elsewhere',body:'other',task_id:blocked.id,op:'mc.fill'});
  assert.deepEqual(r.s.view.status.watchdog,stall);
  r.s.emit('task.update',{tasks:[task(blocked.id,'goal'),task('sibling','goal')],goals:[{id:'goal',status:'active'}]});
  r.s.emit('action.start',{id:'resumed',body:'body',task_id:blocked.id,op:'mc.fill'});
  assert.equal(r.s.view.status.watchdog,undefined);
});

for(const stop_unconfirmed of [false,true])test(`owned needs-help build polls with stop_unconfirmed=${stop_unconfirmed}`,async t=>{
  const r=rig(t,[task('spinner')]);
  const admission={source:'controller',job_id:'build',status:'running',placed:0};
  r.send('admit','spinner',admission,'mc.build');
  const failure={...admission,status:'needs-help',refused:1,stop_unconfirmed};
  for(let i=0;i<15;i++)r.send('failure'+i,'spinner',failure,'mc.build_status');
  await r.w.tick();
  assert.deepEqual(r.calls,stop_unconfirmed?[]:[{kind:'task',id:'spinner',jobs:[{controller:'builds',id:'build'}]}]);
});
