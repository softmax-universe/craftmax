import test from 'node:test';
import assert from 'node:assert/strict';
import {createHudSync,hudLabel,housekeeping} from '../hud.mjs';

const task = (extra={}) => ({title:'Plan and build Eiffel Tower',status:'in_progress',...extra});
const tick = () => new Promise(resolve=>setImmediate(resolve));
function fixture(send) {
  const commands=[],timers=new Map();let seq=0;
  const hud=createHudSync({body:'h_pip',send:send ?? (async command=>commands.push(command)),
    schedule:fn=>{timers.set(++seq,fn);return seq;},unschedule:id=>timers.delete(id)});
  const flush=async()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}await tick();};
  return {hud,commands,timers,flush};
}

test('HUD formats active intent and explicit percentage without inventing progress',()=>{
  assert.equal(hudLabel({tasks:[task()]}),'⛏️ Plan and build Eiffel Tower');
  for(const key of ['progress_pct','progress_percent','progress'])
    assert.equal(hudLabel({tasks:[task({[key]:42.3})]}),'⛏️ Plan and build Eiffel Tower (42%)');
  assert.equal(hudLabel({tasks:[task({progress:0})]}),'⛏️ Plan and build Eiffel Tower (0%)');
  for(const progress of [NaN,Infinity,-1,101,'42',{phase:'building'}])
    assert.equal(hudLabel({tasks:[task({progress})]}),'⛏️ Plan and build Eiffel Tower');
  const long=hudLabel({tasks:[task({title:'X'.repeat(150),progress:100})]});
  assert.equal(long.length,48);assert.ok(long.endsWith(' (100%)'));
  assert.equal(hudLabel({tasks:[task({title:'Build\n\0 a\t tower'})]}),'⛏️ Build a tower');
  assert.equal(hudLabel({tasks:[task({title:'CLEAR'})]}),'⛏️ Task: CLEAR');
});

test('HUD ignores housekeeping and inactive work, prefers world task over Speaker',()=>{
  const memory=task({title:'Learn app capabilities',description:'Write registration to shared/general/apps/craftmax.md, changing no code.'});
  assert.equal(housekeeping(memory),true);
  assert.equal(housekeeping(task({description:'Write to shared/coworlds/ab12/apps/craftmax.md'})),true);
  assert.equal(housekeeping(task({title:'Build a memory palace'})),false);
  for(const extra of [{housekeeping:true},{kind:'housekeeping'},{type:'housekeeping'}])
    assert.equal(hudLabel({tasks:[task(extra)]}),'');
  const view={tasks:[memory,task()],status:{busy:true,activity:'Thinking'},chat:[{role:'user',text:'Build a cabin'}]};
  assert.equal(hudLabel(view),'⛏️ Plan and build Eiffel Tower');
  for(const status of ['done','failed','cancelled','blocked','paused','pending','queued','ended'])
    assert.equal(hudLabel({tasks:[task({status,loop:{phase:'working'}})]}),'');
  assert.equal(hudLabel({tasks:[task({loop:{phase:'ended'}})]}),'');
  assert.equal(hudLabel({tasks:[memory],status:{busy:true,activity:'Thinking'},chat:view.chat}),'💭 Thinking…');
  assert.equal(hudLabel({status:{busy:true,activity:'Thinking'}}),'💭 Thinking…');
  assert.equal(hudLabel({status:{busy:true}}),'💭 Thinking…');
  assert.equal(hudLabel({status:{busy:false,activity:'Thinking'},chat:view.chat}),'');
});

test('HUD never displays internal Using tool labels, preferring a human-friendly goal',()=>{
  for(const title of ['Using task_list','Using task_create','  USING\nmc_query  ']) {
    assert.equal(hudLabel({tasks:[task({title})]}),'💭 Thinking…');
    assert.equal(hudLabel({tasks:[task({title,name:'Using task_update',goal:'Build a tower'})]}),'⛏️ Build a tower');
    assert.equal(hudLabel({tasks:[task({title,progress:42})]}),'💭 Thinking… (42%)');
  }
  assert.equal(hudLabel({tasks:[task({title:'Build using stone'})]}),'⛏️ Build using stone');
});

test('HUD debounces changes, deduplicates successful sends and clears idle once',async()=>{
  const {hud,commands,timers,flush}=fixture();
  hud.syncHud({tasks:[task()]});hud.syncHud({tasks:[task({progress:42})]});
  hud.syncHud({tasks:[task({progress:42})]});assert.equal(timers.size,1);
  await flush();assert.deepEqual(commands,['helper hud h_pip ⛏️ Plan and build Eiffel Tower (42%)']);
  hud.syncHud({tasks:[task({progress:42})]});await flush();assert.equal(commands.length,1);
  hud.syncHud({tasks:[task({status:'done'})]});await flush();
  hud.syncHud({});await flush();assert.equal(commands.at(-1),'helper hud h_pip clear');assert.equal(commands.length,2);
  hud.invalidate();hud.syncHud({});await flush();assert.equal(commands.length,3);
});

test('HUD serializes updates and clears after in-flight work on close',async()=>{
  let release;const commands=[];
  const {hud,flush}=fixture(async command=>{commands.push(command);if(commands.length===1)await new Promise(r=>{release=r;});});
  hud.syncHud({tasks:[task()]});await flush();
  hud.syncHud({tasks:[task({progress:80})]});await flush();assert.equal(commands.length,1);
  release();await tick();await flush();assert.equal(commands.length,2);assert.ok(commands[1].endsWith('(80%)'));
  hud.syncHud({tasks:[task({progress:90})]});await hud.close();await flush();
  assert.equal(commands.length,3);assert.equal(commands[2],'helper hud h_pip clear');
  hud.syncHud({tasks:[task()]});await flush();assert.equal(commands.length,3);
});

test('HUD retries failed sends instead of deduplicating an unconfirmed write',async()=>{
  let attempts=0;const errors=[];const timers=[];
  const hud=createHudSync({body:'h_pip',schedule:fn=>{timers.push(fn);return 1;},unschedule:()=>{},
    onError:e=>errors.push(e),send:async()=>{if(++attempts===1)throw Error('offline');}});
  for(let i=0;i<3;i++){hud.syncHud({tasks:[task()]});timers.shift()?.();await tick();}
  assert.equal(attempts,2);assert.equal(errors.length,1);
  assert.throws(()=>createHudSync({body:'h_pip\nstop',send:()=>{}}),/Invalid HUD body/);
});

test('HUD holds each task label for minDwellMs while keeping voice overlays immediate',async()=>{
  let t=1000;const delays=[],timers=[],commands=[];
  const hud=createHudSync({body:'h_pip',delayMs:150,minDwellMs:2000,now:()=>t,
    schedule:(fn,ms)=>{delays.push(ms);timers.push(fn);return timers.length;},unschedule:()=>{},
    send:async c=>commands.push(c)});
  hud.syncHud({presence:{label:'Checking roof…',mood:'thinking'}});
  assert.equal(delays.at(-1),150);
  timers.pop()();await tick();assert.equal(commands.at(-1),'helper hud h_pip 💭 Checking roof…');
  t=1200;
  hud.syncHud({presence:{label:'Revising plan…',mood:'revising'}});
  assert.equal(delays.at(-1),1800);
  hud.voiceHud({state:'listening',turn:'v1'});await tick();
  assert.equal(commands.at(-1),'helper hud h_pip 🎧 Listening…');
});
