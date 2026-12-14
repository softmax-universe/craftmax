import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {Sidecar,observeController} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {controlHandler} from '../watchdog-control-coglet.mjs';

function rig(t,pause=async()=>({paused:true})) {
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  const tasks=['a','b'].map(id=>({id,status:'in_progress',conversation_id:'thread'}));
  sidecar.emit('task.update',{tasks,goals:[]});
  const watchdog=startWatchdog({sidecar,body:'body',pause,schedule:()=>0,unschedule:()=>{}});
  t.after(()=>watchdog.close());
  const zero=(id,task_id='a',receipt={source:'adapter',result:{status:'done',evidence:{changed:0}}})=>sidecar.emit('action.result',{id,task_id,body:'body',receipt});
  return {sidecar,watchdog,zero};
}

test('completed unchanged controller status pulls stall, increasing pulls do not',async t=>{
  for(const increasing of [false,true]) {
    const calls=[],s=rig(t,async target=>{calls.push(target);return {paused:true};}),observe=observeController(s.sidecar);
    observe({kind:'event',name:'factory/builder/a',event:{id:'admit',type:'act',params:{actuator:'mc_build',args:{body:'body'}}}});
    observe({kind:'event',name:'relay',event:{id:'admitted',type:'answered',params:{request_id:'admit',value:{source:'controller',job_id:'job',status:'running',placed:0}}}});
    for(let i=0;i<40;i++) {
      observe({kind:'event',name:'factory/builder/a',event:{id:'pull'+i,type:'pull',params:{sensor:'mc_build_status',args:{body:'body',job_id:'job'}}}});
      observe({kind:'event',name:'relay',event:{id:'answer'+i,type:'answered',params:{request_id:'pull'+i,value:{source:'controller',job_id:'job',status:'running',placed:increasing?i+1:1,done:false}}}});
    }
    await s.watchdog.tick();assert.equal(calls.length,increasing?0:1);
  }
});

for(const [kind,counter] of [['build','placed'],['clear','removed']]) {
  test(`owned ${kind} poll refusals count as zero and unknown separates zero streaks`,async t=>{
    const calls=[],s=rig(t,async target=>{calls.push(target);return {paused:true};}),observe=observeController(s.sidecar);
    let seq=0;
    const event=(name,type,params)=>observe({kind:'event',name,event:{id:String(++seq),type,params}});
    const status=job_id=>({value:{source:'controller',job_id,status:'running',[counter]:0}});
    const request=(task,type,args,reply)=>{
      const request_id=String(seq+1);
      event('factory/builder/'+task,type,{[type==='act'?'actuator':'sensor']:'mc_'+kind+(type==='pull'?'_status':''),args:{body:'body',...args}});
      event('relay','answered',{request_id,...reply});
    };
    const poll=(reply,args={job_id:'owned'},task='a')=>request(task,'pull',args,reply);
    const refused={error:{code:-32000,data:{code:'not_found'}}};
    const unknown={error:{code:-32000,data:{code:'outcome_unknown'}}};
    request('a','act',{},status('owned'));
    request('b','act',{},status('foreign'));

    for(let i=0;i<14;i++)poll(status('owned'));
    await s.watchdog.tick();assert.deepEqual(calls,[]);
    poll(unknown);
    for(let i=0;i<14;i++)poll(refused);
    await s.watchdog.tick();assert.deepEqual(calls,[]);

    // Neither an unrelated request nor a forged response can spend the 15th zero.
    poll(refused,{job_id:'foreign'});
    poll(refused,{job_id:'owned'},'b');
    poll({...refused,job_id:'owned'},{job_id:'invented',args:{job_id:'owned'}});
    poll(status('owned'),{});
    poll(status('owned'),{job_id:'invented'});
    poll(status('foreign'));
    await s.watchdog.tick();assert.deepEqual(calls,[]);
    poll(refused);
    await s.watchdog.tick();
    assert.deepEqual(calls,[{kind:'task',id:'a',jobs:[{controller:kind+'s',id:'owned'}]}]);
  });
}

for(const error of [{code:-32000,data:{code:'outcome_unknown'},message:'App closed'},'outcome_unknown: timed out waiting for act answer'])
test('real unknown-effect RPC errors break the confirmed zero streak: '+JSON.stringify(error),async t=>{
  const calls=[],s=rig(t,async target=>{calls.push(target);return {paused:true};});
  for(let i=0;i<14;i++)s.zero('zero'+i);
  s.zero('unknown','a',{error});s.zero('last');
  await s.watchdog.tick();assert.equal(calls.length,0);
});

test('one pending retirement does not delay other targets or duplicate in-flight control',async t=>{
  let ack;const calls=[],s=rig(t,async target=>{
    calls.push(target.id);return target.id==='a'?new Promise(resolve=>{ack=resolve;}):{paused:true};
  });
  for(let i=0;i<15;i++)s.zero('a'+i);
  const first=s.watchdog.tick();await turn();
  for(let i=0;i<15;i++)s.zero('b'+i,'b');
  await s.watchdog.tick();assert.deepEqual(calls,['a','b']);
  ack({paused:true});await first;
});

for(const late of [false,true])test('goal retirement refuses a successor during '+(late?'final':'initial')+' publication and retries scoped children',async()=>{
  const tasks=[{id:'a',revision:1,goal_id:'goal',status:'in_progress',conversation_id:'thread'}];
  let successor=true;const updates=[],signals=[];
  const handle=controlHandler({token:'token',publish:async event=>{
    if(event.type==='watchdog.stall') {
      signals.push(event.params.paused);
      if(successor && event.params.paused===late){successor=false;tasks.push({...tasks[0],id:'next',status:'in_progress'});}
      return {result:{}};
    }
    let answer;
    if(event.type==='task.list')answer={tasks:tasks.map(task=>({...task}))};
    else if(event.type==='goal.list')answer={goals:[{id:'goal',status:'active'}]};
    else {
      updates.push(event.params.task_id);
      const task=tasks.find(task=>task.id===event.params.task_id);task.status='blocked';task.revision++;
      answer={};
    }
    return {result:{'factory/orchestrator':answer}};
  }});
  const event={type:'deck.watchdog.pause',id:'request',params:{kind:'goal',id:'goal',thread:'thread',token:'token'}};
  await assert.rejects(handle(event),error=>error.code==='conflict');
  assert.deepEqual(updates,['a']);assert.deepEqual(signals,late?[false,true,false]:[false]);
  assert.equal(tasks[1].status,'in_progress');
  assert.equal((await handle({...event,id:'retry'})).paused,true);
  assert.equal(tasks[1].status,'blocked');
});
