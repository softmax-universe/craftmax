import test from 'node:test';
import assert from 'node:assert/strict';
import {createFacePresence,createFaceObserver} from '../face-presence.mjs';
import {Sidecar,observeController} from '../sidecar.mjs';
import {observeTraceConnector} from '../trace.mjs';
import {createFsfIntentProjection} from '../fsf-intent.mjs';
import {createHudSync} from '../hud.mjs';
const report=(status,phase='planning',done=0,mission='house')=>({mission,intent:'Build a house',status,progress:{done,total:100,unit:'blocks placed',phase}});

test('full live lifecycle is concrete, bounded, and completion settles after three seconds',()=>{
  let at=0;const face=createFacePresence({now:()=>at});
  const check=(type,data,mood,label)=>{const out=face.consume(type,data);assert.equal(out.mood,mood);assert.equal(out.label,label);assert.ok(out.label.length<=48);return out;};
  check('voice',{state:'listening'},'listening','Listening…');
  check('voice',{state:'partial',text:'Build a house'},'listening','Listening: Build a house');
  check('intent.report',report('working'),'thinking','Thinking…');
  at+=2000;
  assert.equal(check('action.start',{id:'clear',op:'mc.clear_area',progress:{total:72}},'working','Clearing site · 72 blocks').milestoneText,'Clearing site · 72 blocks');
  at+=2000;
  check('action.result',{id:'clear',op:'mc.clear_area',status:'rejected'},'snag','Hit a snag — adapting…');
  check('loop.activity',{phase:'thinking'},'revising','Revising plan…');
  // Replayed refusal cannot overwrite the revision.
  check('action.result',{id:'clear',op:'mc.clear_area',status:'rejected'},'revising','Revising plan…');
  at+=2000;
  check('action.start',{op:'mc.take',args:{item:'minecraft:oak_planks'}},'working','Getting oak planks…');
  check('action.start',{op:'mc.fill_area',args:{block:'minecraft:oak_planks'},progress:{total:42}},'working','Building (oak planks) · 42 blocks');
  check('action.result',{id:'floor',op:'mc.fill_area',args:{block:'minecraft:oak_planks'},source:'adapter',changed:42,status:'done'},'working','Building (oak planks) · 42 blocks');
  check('loop.activity',{status:'done'},'done','Done! (42 blocks placed)');
  // Polls/internal bookkeeping do not disable the expiry or replay completion.
  face.consume('action.start',{op:'mc.query'});
  at+=2999;check('tick',{},'done','Done! (42 blocks placed)');
  at++;check('tick',{},'idle','');
  check('loop.activity',{status:'done'},'idle','');
  face.consume('objective',{id:'next'});
  check('loop.activity',{status:'done'},'done','Done! (0 blocks placed)');
});

test('IntentReport recovery and terminal idempotence; prose never leaks raw tools',()=>{
  const face=createFacePresence();
  assert.equal(face.consume('intent.report',report('needs_help')).mood,'snag');
  assert.equal(face.consume('intent.report',report('working','condition')).mood,'revising');
  const done=face.consume('intent.report',report('done','building',12));
  assert.equal(done.label,'Done! (12 blocks placed)');
  assert.equal(face.consume('intent.report',report('working','planning')).mood,'done');
  assert.equal(face.consume('intent.report',report('working','planning',0,'next')).mood,'thinking');
  for(const op of ['bash','task_create','Using task_create'])assert.equal(face.consume('action.start',{op}).label,'Thinking…');
  assert.ok(face.consume('voice',{text:'👩'.repeat(100)}).label.length<=48);
  assert.equal(face.consume('action.start',{op:'mc.place',args:{block:'bash <secret>'}}).label,'Building (materials)…');
});

test('phase milestone limiter never emits per-block or repeated snag spam',()=>{
  let at=0;const face=createFacePresence({now:()=>at});
  face.consume('action.start',{op:'mc.place'});
  for(let i=0;i<100;i++)assert.equal(face.consume('action.result',{id:i,op:'mc.place',status:'done',source:'adapter',changed:1}).milestoneText,null);
  at=2000;assert.ok(face.consume('action.result',{id:'fail',op:'mc.place',status:'rejected'}).milestoneText);
  for(let i=0;i<100;i++){face.consume('loop.activity',{phase:'thinking'});assert.equal(face.consume('loop.activity',{status:'needs_help'}).milestoneText,null);}
});

test('observer handles concrete tasks, Speaker end, disconnect and new objective counters',()=>{
  const face=createFaceObserver();
  face.consume('state.update',{status:{busy:true}});
  assert.equal(face.consume('state.update',{status:{busy:false}}).mood,'idle');
  const task=(status,id='t')=>({id,status,loop:{phase:'condition'}});
  assert.equal(face.consume('task.update',{tasks:[task('queued')]}).mood,'idle');
  assert.equal(face.consume('task.update',{tasks:[task('running')]}).mood,'thinking');
  face.consume('action.result',{id:1,op:'mc.place',source:'adapter',status:'done',changed:2});
  assert.equal(face.consume('task.update',{tasks:[task('done'),task('queued','next')]}).label,'Done! (2 blocks placed)');
  assert.equal(face.consume('task.update',{tasks:[task('running','next')]}).mood,'thinking');
  assert.equal(face.consume('task.update',{tasks:[task('done','next')]}).label,'Done! (0 blocks placed)');
  face.consume('state.update',{status:{connected:false}});
  assert.equal(face.consume('task.update',{tasks:[task('running','next')]}).mood,'thinking');
});

test('selected controller jobs, terminal replay, status polls and confirmed Stop',()=>{
  const face=createFaceObserver(), view={status:{body:'h_pip'}};
  const result=(job_id,status,op='mc.build')=>({source:'controller',id:job_id+status,body:'h_pip',job_id,status,op,progress:{placed:5}});
  assert.equal(face.consume('action.start',{body:'other',op:'mc.place'},view).mood,'idle');
  assert.equal(face.consume('action.result',result('old','running'),view).mood,'working');
  face.consume('action.result',result('new','running'),view);
  assert.equal(face.consume('action.result',result('old','done','mc.build_status'),view).mood,'working');
  assert.equal(face.consume('controller.job.ended',{job_id:'new',status:'done'},view).mood,'done');
  assert.equal(face.consume('action.result',result('new','running'),view).mood,'done');
  face.consume('action.start',{id:'follow',op:'mc.follow'},view);
  assert.equal(face.consume('action.result',{id:'stop',op:'mc.stop',status:'done'},view).mood,'idle');
  assert.equal(face.consume('action.result',{id:'follow',op:'mc.follow',status:'done'},view).mood,'idle');
});

test('sidecar projects Connector traces and loop transitions into retained milestones',()=>{
  let at=0;const sidecar=new Sidecar(500,{now:()=>at});
  sidecar.emit('state.update',{status:{body:'h_pip',connected:true}});
  sidecar.transportTrace=true;
  sidecar.emit('trace.action',{phase:'dispatch-attempt',id:1,body:'h_pip',op:'mc.place',args:{block:'minecraft:stone'}});
  assert.equal(sidecar.snapshot().presence.label,'Building (stone)…');
  sidecar.emit('trace.action',{phase:'result',id:1,body:'h_pip',op:'mc.place',source:'adapter',status:'done',changed:1,args:{block:'minecraft:stone'}});
  sidecar.emit('loop.activity',{status:'done'});
  assert.equal(sidecar.snapshot().presence.label,'Done! (1 blocks placed)');
  at=3000;sidecar.projectPresence('tick');
  assert.equal(sidecar.snapshot().presence.mood,'idle');
  assert.equal(sidecar.snapshot().recent_events.filter(e=>e.type==='presence.update').length,2);
});

test('native projection admits presence only after authenticated focus/report fences',()=>{
  let at=0;const routerSource=`surface:${'a'.repeat(64)}`, missionSource=`coglet:${'b'.repeat(64)}`;
  const p=createFsfIntentProjection({routerSource,missionSource,now:()=>at});
  const event=(kind,payload,seq=1)=>({source:kind==='face.focus'?routerSource:missionSource,kind,payload,seq,logical_time:seq,correlation_id:'c'.repeat(32)});
  assert.equal(p.accept(event('intent.report',report('done'))),false);
  assert.equal(p.snapshot().presence.mood,'idle');
  assert.equal(p.accept(event('face.focus',{mission:'house',intent:'Build a house',audience:'user'})),true);
  assert.equal(p.accept(event('intent.report',report('needs_help'),2)),true);
  assert.equal(p.snapshot().presence.mood,'snag');
  assert.equal(p.accept(event('intent.report',report('working','condition'),3)),true);
  assert.equal(p.snapshot().presence.mood,'revising');
  assert.equal(p.accept(event('intent.report',report('done','building',12),4)),true);
  assert.equal(p.snapshot().presence.label,'Done! (12 blocks placed)');
  at=3000;assert.equal(p.snapshot().presence.mood,'idle');
  assert.equal(p.accept(event('intent.report',report('done','building',12),5)),false);
  assert.equal(p.snapshot().presence.mood,'idle');p.close();
});

test('Speaker recovers inside a busy turn and controller totals reach completion',()=>{
  const sidecar=new Sidecar();sidecar.pinThread('speaker');
  sidecar.emit('state.update',{status:{connected:true,body:'h_pip'}});
  const busy=value=>sidecar.notice({method:'chat.state',params:{thread:'speaker',busy:value,activity:'thinking'}},'controller');
  busy(true);
  sidecar.emit('action.result',{id:'failed',op:'mc.place',receipt:{status:'rejected'}});
  assert.equal(sidecar.snapshot().presence.mood,'snag');
  busy(true);assert.equal(sidecar.snapshot().presence.mood,'revising');
  busy(false);assert.equal(sidecar.snapshot().presence.mood,'idle');
  const result=(status)=>sidecar.emit('action.result',{id:status,op:'mc.build_status',source:'controller',receipt:{source:'controller',job_id:'build',status,done:status==='done',placed:42}});
  result('running');result('done');
  assert.equal(sidecar.snapshot().presence.label,'Done! (42 blocks placed)');
  const face=createFaceObserver();
  face.consume('action.result',{source:'controller',op:'mc.build',job_id:'j',status:'running',progress:{placed:37}});
  assert.equal(face.consume('controller.job.ended',{job_id:'j',status:'done'}).label,'Done! (37 blocks placed)');
});

test('controller end preserves newer adapter-confirmed placements without a final poll',()=>{
  const sidecar=new Sidecar(), trace=observeTraceConnector(sidecar,'h_pip');
  sidecar.emit('state.update',{status:{connected:true,body:'h_pip'}});
  sidecar.emit('action.result',{id:'start',op:'mc.build',receipt:{source:'controller',job_id:'build',status:'running',placed:0}});
  for(const id of [101,102]) {
    trace.log({direction:'to_adapter',message:{id,method:'mc.place',params:{body:'h_pip',args:{block:'stone'}}}});
    trace.outcome({id,body:'h_pip',op:'mc.place',source:'adapter',result:{status:'done',evidence:{changed:[{x:id,y:0,z:0}]}}});
  }
  sidecar.emit('controller.job.ended',{job_id:'build',status:'done'});
  assert.equal(sidecar.snapshot().presence.label,'Done! (2 blocks placed)');
});

test('traced direct actions retire both logical and wire pending IDs on Speaker idle',()=>{
  const sidecar=new Sidecar(), observe=observeController(sidecar), trace=observeTraceConnector(sidecar,'h_pip');
  sidecar.emit('state.update',{status:{connected:true,body:'h_pip',busy:true}});
  const event=(id,type,params)=>observe({kind:'event',name:'speaker',event:{id,type,params}});
  event('start','craftmax.act',{request_id:'logical',op:'mc.goto',body:'h_pip',args:{}});
  trace.log({direction:'to_adapter',message:{id:123,method:'mc.goto',params:{body:'h_pip',args:{}}}});
  trace.outcome({id:123,body:'h_pip',op:'mc.goto',source:'adapter',result:{status:'done'}});
  event('end','craftmax.act.result',{request_id:'logical',source:'adapter',status:'done'});
  sidecar.emit('state.update',{status:{busy:false}});
  assert.equal(sidecar.snapshot().presence.mood,'idle');
  // A pending wire action still owns working presence until it settles.
  sidecar.emit('state.update',{status:{busy:true}});
  trace.log({direction:'to_adapter',message:{id:124,method:'mc.goto',params:{body:'h_pip',args:{}}}});
  sidecar.emit('state.update',{status:{busy:false}});
  assert.equal(sidecar.snapshot().presence.mood,'working');
});

test('paused, blocked, ended and removed tasks retire without stale labels',()=>{
  for(const inactive of [{status:'paused'},{status:'blocked'},{status:'running',loop:{phase:'ended'}},null]) {
    const face=createFaceObserver();
    face.consume('task.update',{tasks:[{id:'t',status:'running',loop:{phase:'work'}}]});
    assert.equal(face.consume('task.update',{tasks:inactive?[{id:'t',...inactive}]:[]}).mood,'idle');
    assert.equal(face.consume('task.update',{tasks:[{id:'next',status:'running'}]}).mood,'thinking');
  }
});

test('observed successors acquire focus without stealing a live task',()=>{
  const face=createFaceObserver();
  const a={id:'a',status:'running',loop:{phase:'work'}},b={id:'b',status:'running',loop:{phase:'condition'}};
  face.consume('task.update',{tasks:[a,b]});
  face.consume('action.start',{id:'build',op:'mc.place',args:{block:'stone'}});
  assert.equal(face.consume('task.update',{tasks:[b,a]}).label,'Building (stone)…');
  assert.equal(face.consume('task.update',{tasks:[b]}).label,'Thinking…');
  assert.equal(face.consume('task.update',{tasks:[{...b,status:'done'}]}).mood,'done');
});

test('last wire and logical settlements publish idle after Speaker already ended',()=>{
  for(const logicalFirst of [true,false]) {
    const sidecar=new Sidecar();sidecar.transportTrace=true;
    sidecar.emit('state.update',{status:{body:'h_pip',busy:true}});
    sidecar.emit('action.start',{id:'logical',body:'h_pip',op:'mc.goto'});
    sidecar.emit('trace.action',{phase:'dispatch-attempt',id:123,body:'h_pip',op:'mc.goto'});
    sidecar.emit('state.update',{status:{busy:false}});
    assert.equal(sidecar.snapshot().presence.mood,'working');
    const logical=()=>sidecar.emit('action.result',{id:'logical',receipt:{source:'adapter',status:'done'}});
    const wire=()=>sidecar.emit('trace.action',{phase:'result',id:123,body:'h_pip',op:'mc.goto',source:'adapter',status:'done'});
    (logicalFirst?logical:wire)();
    assert.equal(sidecar.snapshot().presence.mood,'working');
    (logicalFirst?wire:logical)();
    assert.equal(sidecar.snapshot().presence.mood,'idle');
  }
});

test('Stop retires pending requests and jobs across successor work',()=>{
  const sidecar=new Sidecar();
  sidecar.emit('state.update',{status:{body:'h_pip',busy:true}});
  const result=d=>sidecar.emit('action.result',{...d,receipt:d.source==='controller'?{...d,done:d.status==='done'}:{source:'adapter',result:{status:d.status}}});
  sidecar.emit('action.start',{id:'old',op:'mc.place'});
  result({id:'job-start',op:'mc.build',source:'controller',job_id:'old-job',status:'running'});
  result({id:'stop',op:'mc.stop',status:'done'});
  sidecar.emit('action.start',{id:'next',op:'mc.goto'});
  result({id:'old',op:'mc.place',source:'adapter',status:'done',changed:5});
  assert.equal(sidecar.snapshot().presence.label,'Moving to the worksite…');
  result({id:'late-poll',op:'mc.build_status',source:'controller',job_id:'old-job',status:'done',progress:{placed:99}});
  assert.equal(sidecar.snapshot().presence.label,'Moving to the worksite…');
  sidecar.emit('loop.activity',{status:'done'});
  assert.equal(sidecar.snapshot().presence.label,'Done! (0 blocks placed)');
});

test('Stop fences previously unseen status jobs and focused task snapshots',()=>{
  const sidecar=new Sidecar();
  sidecar.emit('state.update',{status:{body:'h_pip',busy:true}});
  sidecar.emit('task.update',{tasks:[{id:'old-task',status:'running'}]});
  sidecar.emit('action.start',{id:'old-poll',op:'mc.build_status'});
  sidecar.emit('action.result',{id:'stop',op:'mc.stop',receipt:{source:'adapter',result:{status:'done'}}});
  sidecar.emit('action.start',{id:'next',op:'mc.goto'});
  sidecar.emit('action.result',{id:'old-poll',op:'mc.build_status',receipt:{source:'controller',job_id:'unseen',status:'done',done:true,placed:99}});
  assert.equal(sidecar.snapshot().presence.label,'Moving to the worksite…');
  sidecar.emit('task.update',{tasks:[{id:'old-task',status:'done'}]});
  assert.equal(sidecar.snapshot().presence.label,'Moving to the worksite…');
  sidecar.emit('task.update',{tasks:[{id:'old-task',status:'done'},{id:'fresh',status:'running'}]});
  assert.equal(sidecar.snapshot().presence.label,'Thinking…');
});

test('HUD mood opt-in, safe rejection fallback and mood-only transitions',async()=>{
  const commands=[],timers=[];
  const hud=createHudSync({body:'h_pip',supportsMood:true,send:async c=>{commands.push(c);if(c.includes('--mood'))throw Error('old adapter');},schedule:fn=>{timers.push(fn);return timers.length;},unschedule:()=>{}});
  const flush=async()=>{timers.splice(0).forEach(fn=>fn());await new Promise(setImmediate);};
  hud.syncHud({presence:{label:'Revising plan…',mood:'revising'}});await flush();
  assert.deepEqual(commands,['helper hud h_pip --mood revising ⛏️ Revising plan…','helper hud h_pip ⛏️ Revising plan…']);
  hud.syncHud({presence:{label:'Revising plan…',mood:'working'}});await flush();
  assert.equal(commands.at(-1),'helper hud h_pip ⛏️ Revising plan…');
  await hud.close();
});


test('reselected retained work survives a busy Stop refresh and refusal',()=>{
  const observer=createFaceObserver();
  const intent={inspectors:[{id:'slow',status:'working',progress:{done:1,total:3,unit:'steps',phase:'acting'}}]};
  const pip={status:{body:'h_pip',mode:'coglet',connected:true,busy:false},intent};
  const dot={status:{body:'h_dot',mode:'coglet',connected:true,busy:false},intent:null};
  observer.consume('state.update',pip,pip);
  observer.consume('state.update',dot,dot);
  assert.equal(observer.consume('state.update',pip,pip).mood,'working');
  const busy={...pip,status:{...pip.status,busy:true}};
  assert.equal(observer.consume('state.update',busy,busy).mood,'working');
  assert.equal(observer.consume('action.result',{id:1,body:'h_pip',op:'mc.stop',status:'rejected'},busy).mood,'working');
  assert.equal(observer.consume('state.update',pip,pip).mood,'working');
});


test('selection resets preserve retired action fences after runtime custody loss',()=>{
  const observer=createFaceObserver();
  const pip={status:{body:'h_pip',mode:'coglet',connected:true,busy:false},intent:null};
  const dot={status:{body:'h_dot',mode:'coglet',connected:true,busy:false},intent:null};
  observer.consume('state.update',pip,pip);
  observer.consume('action.start',{id:77,body:'h_pip',op:'mc.goto'},pip);
  assert.equal(observer.consume('state.update',pip,pip).mood,'idle');
  observer.consume('state.update',dot,dot);
  observer.consume('state.update',pip,pip);
  assert.equal(observer.consume('action.result',{id:77,body:'h_pip',op:'mc.goto',status:'rejected'},pip).mood,'idle');
});
