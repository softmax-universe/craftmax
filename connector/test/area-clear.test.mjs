import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import {AreaClears,clearActuator,clearSensor,supportsClear} from '../area-clear.mjs';
import {watchdogJobRetirement} from '../../examples/aide-command-deck/watchdog-control.mjs';

const body='h_00000001',other='h_00000002';
const ops=['mc.clear_area','mc.stop','mc.query'];
const pos=(x,y,z)=>({x,y,z});
const key=p=>`${p.x},${p.y},${p.z}`;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=3000) {
  const end=performance.now()+ms;
  while(!fn()){if(performance.now()>=end)assert.fail('condition timed out');await delay(2);}
}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
const envelope=(extra={})=>({body,min:pos(0,1,0),max:pos(1,2,1),floor:0,blocks:['minecraft:dirt'],...extra});
const adapter=(a,result)=>({source:'adapter',id:a.id,result});
const stopResult={status:'done',code:'stopped',evidence:{}};
const skip=(a,code)=>adapter(a,{status:'done',code:'area_cleared',evidence:{changed:[],skipped:[{pos:pos(a.args.x,a.args.y,a.args.z),code}],completed:0}});
const changed=a=>adapter(a,{status:'done',code:'area_cleared',evidence:{changed:[{pos:pos(a.args.x,a.args.y,a.args.z),from:'minecraft:dirt',to:'minecraft:air'}],skipped:[],completed:1}});
class Fake extends EventEmitter {
  constructor() {
    super();this.routes=new Map();this.servers=new Map([['s',{ready:true,lastSend:-Infinity,connectionGap:0,bodyNext:new Map()}]]);
    this.options={now:()=>performance.now()};this.calls=[];this.world=new Map();this.paced=0;this.sequence=0;
    this.appear(body,false);
  }
  appear(b=body,emit=true,data={}) {
    const route={server:'s',generation:++this.sequence,capabilities:{ops:[...ops],creative:true}};
    this.routes.set(b,route);
    if(emit)this.emit('notification',{server:'s',message:{method:'body.appeared',params:{body:b,data:{pos:pos(0,4,0),...data,owner:{player:'p_00000001',online:true,stop_epoch:'default',...data.owner}}}}});
    return route;
  }
  state(data,b=body){this.emit('notification',{server:'s',message:{method:'mc.state',params:{body:b,data}}});}
  disconnect(b=body){this.routes.delete(b);this.emit('status',{server:'s',state:'backoff'});}
  act(op,b,args,options) {
    const route=this.routes.get(b),s=this.servers.get(route?.server),id=`action-${++this.sequence}`;
    const local=code=>Promise.resolve({source:'local',id,result:{status:'rejected',code}});
    if(!s||!options.admit())return local('disconnected');
    const at=this.options.now();
    if(!options.safetyStop&&(at<s.lastSend+s.connectionGap||at<(s.bodyNext.get(b)??-Infinity))){this.paced++;return local('paced');}
    const a={op,body:b,args:structuredClone(args),options,route,id,at};this.calls.push(a);
    s.lastSend=at;s.bodyNext.set(b,at+(s.bodyGap??0));
    if(this.handler)return Promise.resolve(this.handler(a));
    return Promise.resolve(this.apply(a));
  }
  apply(a) {
    if(a.op==='mc.stop')return adapter(a,stopResult);
    assert.equal(a.op,'mc.clear_area');assert.equal(a.options.safetyStop,undefined);
    const results=[];
    for(let x=Math.min(a.args.x,a.args.x2);x<=Math.max(a.args.x,a.args.x2);x++)
      for(let z=Math.min(a.args.z,a.args.z2);z<=Math.max(a.args.z,a.args.z2);z++){
        const p=pos(x,a.args.y,z),single={...a,args:{...a.args,...p}};
        const block=this.world.get(key(p))??'minecraft:dirt';
        if(block==='minecraft:air')results.push(skip(single,'already_air'));
        else if(!a.args.blocks.includes(block))results.push(skip(single,'filtered'));
        else {this.world.set(key(p),'minecraft:air');results.push(changed(single));}
      }
    return adapter(a,{status:'done',code:'area_cleared',evidence:{
      changed:results.flatMap(r=>r.result.evidence.changed),skipped:results.flatMap(r=>r.result.evidence.skipped),
      completed:results.reduce((n,r)=>n+r.result.evidence.completed,0)}});
  }
}
function setup(t) {
  const c=new Fake(),m=new AreaClears(c);c.appear();t.after(()=>m.close());
  const start=e=>{const s=m.start(envelope(e));return {initial:s,status:()=>m.status({body:e?.body??body,job_id:s.job_id})};};
  return {c,m,start};
}

test('settled clear emits exactly one terminal event for each outcome; Stop intent alone never emits',async t=>{
  for(const expected of ['done','failed','cancelled','stopped']) {
    const c=new Fake(),ended=[],m=new AreaClears(c,e=>ended.push(e));c.appear();t.after(()=>m.close());
    const held=deferred(),barrier=deferred();
    if(expected!=='done')c.handler=a=>a.op==='mc.stop'?barrier.promise:expected==='failed'?adapter(a,{status:'rejected',code:'not_in_claim',evidence:{}}):held.promise;
    const job=m.start(envelope({max:pos(0,1,0)}));
    await until(()=>c.calls.length>0);
    if(expected==='cancelled')void m.stop(body);
    if(expected==='stopped')c.emit('notification',{server:'s',message:{method:'body.stopped',params:{body,data:{reason:'owner_stop',stop_epoch:'next'}}}});
    if(expected!=='done') {
      await until(()=>c.calls.some(a=>a.op==='mc.stop'));
      assert.equal(ended.length,0,'unconfirmed stop is not terminal settlement');
      barrier.resolve(adapter(c.calls.find(a=>a.op==='mc.stop'),stopResult));
    }
    await until(()=>ended.length===1);
    assert.equal(ended[0].status,expected);assert.equal(ended[0].job_id,job.job_id);assert.equal(ended[0].kind,'clear');
    await m.stop(body);m.status({body,job_id:job.job_id});held.resolve({source:'local'});await delay(5);
    assert.equal(ended.length,1);
  }
});

test('native owner Stop retains its current cancelled child prefix without reviving work',async t=>{
  const {c,start}=setup(t),held=deferred();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start({min:pos(0,1,0),max:pos(19,10,19)});await until(()=>c.calls.length===1);
  const a=c.calls[0];c.emit('notification',{server:'s',message:{method:'body.stopped',params:{body,data:{reason:'owner_stop',stop_epoch:'after'}}}});
  held.resolve(adapter(a,{status:'cancelled',code:'stopped',evidence:{changed:[{pos:pos(a.args.x,a.args.y,a.args.z),from:'minecraft:dirt',to:'minecraft:air'}],skipped:[],completed:1}}));
  c.state({owner:{online:true,stop_epoch:'after'}});
  await until(()=>!status().stop_unconfirmed);await delay(5);
  assert.equal(status().status,'owner_stopped');assert.equal(status().cells_done,1);assert.equal(status().cells[0].receipt.status,'cancelled');
  assert.equal(c.calls.filter(a=>a.op==='mc.clear_area').length,1);
});
test('air-origin changes never prove a removed block',async t=>{
  const {c,start}=setup(t);c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):adapter(a,{status:'done',code:'area_cleared',evidence:{changed:[{pos:pos(a.args.x,a.args.y,a.args.z),from:'minecraft:air',to:'minecraft:air'}],skipped:[],completed:1}});
  const {status}=start({max:pos(0,1,0),blocks:['minecraft:air']});await until(()=>status().status!=='running');
  assert.equal(status().cells_done,0);assert.equal(status().code,'invalid_receipt');
});
test('partial terminal receipts retain confirmed prefix and original refusal codes',async t=>{
  for(const refused of [false,true]) {
    const {c,start}=setup(t);
    c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):adapter(a,refused
      ?{status:'rejected',code:'invalid_region',evidence:{}}
      :{status:'failed',code:'interrupted',evidence:{changed:[{pos:pos(a.args.x,a.args.y,a.args.z),from:'minecraft:dirt',to:'minecraft:air'}],skipped:[],completed:1}});
    const {status}=start({min:pos(0,1,0),max:pos(19,10,19)});
    await until(()=>!status().stop_unconfirmed&&status().status!=='running');
    assert.equal(status().code,refused?'invalid_region':'interrupted');
    assert.equal(status().cells_done,refused?0:1);
    if(!refused)assert.equal(status().cells[0].receipt.status,'failed');
    assert.equal(c.calls.filter(a=>a.op==='mc.clear_area').length,1);
  }
});
test('reach interruption survives mc_clear_status with partial prefix and original receipt',async t=>{
  const {c,m,start}=setup(t);
  c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):adapter(a,{
    status:'failed',code:'interrupted',note:'out_of_reach',evidence:{
      changed:[{pos:pos(a.args.x,a.args.y,a.args.z),from:'minecraft:dirt',to:'minecraft:air'}],
      skipped:[],completed:1}});
  const {status}=start({min:pos(0,1,0),max:pos(11,1,21)});
  await until(()=>!m.active(body));
  const s=status();
  assert.equal(s.status,'out_of_reach');assert.equal(s.code,'out_of_reach');
  assert.equal(s.done,false);assert.equal(s.total,264);assert.equal(s.cells_done,1);
  assert.equal(s.cells[0].receipt.code,'interrupted');
  assert.equal(s.cells[0].outcome,'removed');assert.equal(s.cells[1].outcome,'unknown');
  assert.equal(c.calls.filter(a=>a.op==='mc.clear_area').length,1);
  assert.equal(s.stop_unconfirmed,false);
});

test('negotiated deadline caps constrain child and emergency Stop deadlines',async t=>{
  const {c,m,start}=setup(t);c.servers.get('s').hello={limits:{deadline_s_max:5}};
  c.handler=a=>{assert.ok(a.options.deadline_s<=5);return a.op==='mc.stop'?adapter(a,stopResult):adapter(a,{status:'rejected',code:'invalid_region',evidence:{}});};
  const {status}=start();await until(()=>status().status!=='running'&&!status().stop_unconfirmed);
  assert.equal(status().code,'invalid_region');assert.ok(c.calls.some(a=>a.op==='mc.stop'));
  assert.doesNotThrow(()=>m.start(envelope()));
});

test('native owner Stop fences between children and its epoch survives reconnect',async t=>{
  for(const disconnected of [false,true]) {
    const {c,m,start}=setup(t);c.appear(body,true,{owner:{player:'p_00000001',online:true,stop_epoch:'before'}});
    c.servers.get('s').connectionGap=150;
    const {status}=start({min:pos(0,1,0),max:pos(2,1,0)});
    await until(()=>status().cells_done===1);
    if(disconnected)c.disconnect();
    else c.emit('notification',{server:'s',message:{method:'body.stopped',params:{body,data:{reason:'owner_stop',stop_epoch:'after'}}}});
    if(disconnected)c.appear(body,true,{owner:{player:'p_00000001',online:true,stop_epoch:'after'}});
    await delay(400);
    assert.equal(status().status,'owner_stopped');assert.equal(status().cells_done,1);
    assert.equal(c.calls.filter(a=>a.op==='mc.clear_area').length,1);
    assert.equal(status().stop_unconfirmed,false);assert.equal(m.active(body),false);
  }
});

test('clear refuses missing Stop custody; foreign/malformed events cannot cancel and state epochs fence work',async t=>{
  const {c,m,start}=setup(t);c.appear(body,true,{owner:{stop_epoch:undefined}});
  assert.throws(()=>start(),{code:'stop_epoch_required'});assert.equal(c.calls.length,0);
  c.state({owner:{player:'p_00000001',online:true,stop_epoch:'bound'}});
  c.servers.get('s').connectionGap=150;
  const {status}=start({max:pos(2,1,0)});await until(()=>status().cells_done===1);
  for(const [server,data] of [['other',{reason:'owner_stop',stop_epoch:'new'}],['s',{reason:'owner_stop'}],['s',{reason:'other',stop_epoch:'new'}]])
    c.emit('notification',{server,message:{method:'body.stopped',params:{body,data}}});
  assert.equal(status().status,'running');
  c.state({task:null});assert.equal(status().status,'running');
  c.state({owner:{stop_epoch:'changed'}});await until(()=>!m.active(body));
  assert.equal(status().status,'owner_stopped');assert.equal(status().cells_done,1);
  const fresh=start({max:pos(0,1,0)});await until(()=>fresh.status().done);
});

test('native Stop wins over a held last-child receipt; late success cannot revive or credit it',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start({max:pos(0,1,0)});await until(()=>c.calls.length===1);
  c.emit('notification',{server:'s',message:{method:'body.stopped',params:{body,data:{reason:'owner_stop',stop_epoch:'new'}}}});
  await until(()=>!m.active(body));const final=status();
  held.resolve(changed(c.calls[0]));await delay(10);
  assert.equal(final.status,'owner_stopped');assert.equal(final.cells_done,0);assert.deepEqual(status(),final);
});

test('self-contained schemas, complete capabilities and strict request validation',t=>{
  const {c,m}=setup(t),valid=new Ajv({strict:false}).compile(clearActuator.args);
  assert.equal(valid(envelope()),true);assert.equal(valid(envelope({floor:null})),false);
  assert.ok(new Ajv({strict:false}).compile(clearSensor.pull.args)({body,job_id:'x'}));
  assert.equal(supportsClear(undefined),false);assert.equal(supportsClear({capabilities:{}}),false);
  assert.equal(supportsClear(c.routes.get(body)),true);
  for(const patch of [{extra:1},{body:'bad'},{min:pos(-30000001,0,0)},{max:pos(1,2048,1)},
    {min:{x:0,y:1,z:0,q:0}},{max:pos(-1,2,1)},{floor:2},{floor:-1},{floor:1.1},
    {blocks:[]},{blocks:['dirt']},{blocks:['minecraft:dirt','minecraft:dirt']},{blocks:Array(17).fill('minecraft:dirt')},
    {deadline_s:0},{deadline_s:3601},{deadline_s:1.5},{min:pos(NaN,1,0)}]) {
    assert.throws(()=>m.start(envelope(patch)));assert.equal(c.calls.length,0);
  }
  assert.throws(()=>m.start(envelope({max:pos(32768,2,1)})),{code:'invalid_region'});
  c.routes.get(body).capabilities.ops.pop();assert.throws(()=>m.start(envelope()),{code:'not_found'});
});

test('immediate snapshot, top-down nearest-column order, preserved floor and paginated receipt-linked cells',async t=>{
  const {c,m,start}=setup(t);c.appear(body,true,{pos:pos(3,8,2)});
  const {initial,status}=start({max:pos(3,6,3),floor:1});
  assert.equal(initial.done,false);assert.equal(initial.cells_done,0);assert.equal(initial.total,80);
  assert.equal(initial.cells.length,64);assert.equal(initial.next_cursor,64);assert.equal(c.calls.length,0);
  assert.deepEqual(initial.cells[0],{x:3,y:6,z:2,outcome:'pending',receipt:null});
  await until(()=>status().done);
  const out=status(),last=m.status({body,job_id:initial.job_id,cursor:64});
  assert.equal(out.removed,80);assert.equal(out.cells_done,80);assert.equal(out.pending,0);
  assert.equal(last.cells.length,16);assert.equal(last.next_cursor,null);assert.equal(m.active(body),false);
  const cells=[...out.cells,...last.cells];
  assert.equal(new Set(cells.map(key)).size,80);
  assert.ok(cells.every(p=>p.y>1&&c.calls.some(a=>a.id===p.receipt.id&&a.op==='mc.clear_area')));
  assert.deepEqual(c.calls.map(a=>key(a.args)),cells.map(key));
  assert.ok(c.calls.every(a=>a.args.blocks[0]==='minecraft:dirt'));
  for(let i=1;i<cells.length;i++) {
    assert.ok(cells[i].y<=cells[i-1].y);
    if(cells[i].y===cells[i-1].y){
      const distance=p=>(p.x-cells[i-1].x)**2+(p.z-cells[i-1].z)**2;
      assert.equal(distance(cells[i]),Math.min(...cells.slice(i).filter(p=>p.y===cells[i].y).map(distance)));
    }
  }
  assert.throws(()=>m.status({body:other,job_id:initial.job_id}),{code:'not_found'});
  assert.throws(()=>m.status({body,job_id:initial.job_id,cursor:81}),{code:'invalid'});
});

test('4000-cell region is driven once without model turns; native filtered and air receipts stay honest',async t=>{
  const {c,m,start}=setup(t);
  let air=0,filtered=0;
  for(let y=1;y<=10;y++)for(let x=0;x<20;x++)for(let z=0;z<20;z++) {
    const n=x+20*z+400*(y-1),block=n%3===0?'minecraft:air':n%3===1?'minecraft:stone':'minecraft:dirt';
    if(block==='minecraft:air')air++;if(block==='minecraft:stone')filtered++;
    c.world.set(key(pos(x,y,z)),block);
  }
  const {initial,status}=start({max:pos(19,10,19)});
  await until(()=>status().done,10000);
  assert.equal(status().total,4000);assert.equal(status().removed,4000-air-filtered);assert.equal(status().skipped,air+filtered);
  assert.ok(c.calls.length<=400,`32-cell strips must reduce 4000 round trips below 400 despite route turns: got ${c.calls.length}`);
  assert.equal(new Set(c.calls.map(a=>a.id)).size,c.calls.length);
  assert.ok(c.calls.every(a=>a.args.y===a.args.y2&&(Math.abs(a.args.x2-a.args.x)+1)*(Math.abs(a.args.z2-a.args.z)+1)<=32));
  const cells=[];for(let cursor=0;cursor!==null;){const s=m.status({body,job_id:initial.job_id,cursor});cells.push(...s.cells);cursor=s.next_cursor;}
  assert.equal(cells.length,4000);assert.ok(cells.every(p=>p.receipt&&p.outcome!=='pending'));
  assert.equal([...c.world.values()].filter(v=>v==='minecraft:stone').length,filtered);
});

test('empty-air strips need every native receipt despite empty sparse scans',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  for(let x=0;x<128;x++)c.world.set(key(pos(x,1,0)),'minecraft:air');
  c.state({scan:[],near:[]});
  c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {initial,status}=start({max:pos(127,1,0)});
  await until(()=>c.calls.length===1);
  assert.equal(status().cells_done,0);assert.equal(status().pending,128);
  assert.equal(c.calls[0].args.x2-c.calls[0].args.x,31);
  c.handler=a=>c.apply(a);held.resolve(c.apply(c.calls[0]));
  await until(()=>status().done);
  assert.equal(c.calls.length,4);assert.equal(status().removed,0);assert.equal(status().skipped,128);
  const cells=[...status().cells,...m.status({body,job_id:initial.job_id,cursor:64}).cells];
  assert.ok(cells.every(c=>c.code==='already_air'&&c.receipt?.op==='mc.clear_area'));
});

test('not_in_claim is a refusal, never credited as completion',async t=>{
  const {c,m,start}=setup(t);c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):skip(a,'not_in_claim');
  const {status}=start();await until(()=>!m.active(body));
  const out=status();assert.equal(out.done,false);assert.equal(out.status,'not_in_claim');
  assert.equal(out.cells_done,0);assert.equal(out.pending,out.total);assert.equal(out.cells[0].outcome,'refused');
  assert.equal(out.cells[0].receipt.id,c.calls[0].id);assert.equal(out.stop_unconfirmed,false);
});

test('reject malformed, incomplete, foreign or duplicate cell receipts',async t=>{
  for(const alter of [r=>{r.evidence.changed=[];},r=>{r.evidence.changed.push(r.evidence.changed[0]);r.evidence.completed=2;},
    r=>{r.evidence.changed[0].pos.x=99;},r=>{r.evidence.completed=0;},r=>{r.evidence.changed[0].from='minecraft:diamond_block';},
    r=>{r.evidence.changed[0].to='minecraft:stone';},r=>{r.evidence.skipped=[r.evidence.changed[0]];}]) {
    const {c,m,start}=setup(t);c.handler=a=>{if(a.op==='mc.stop')return adapter(a,stopResult);const r=changed(a);alter(r.result);return r;};
    const {status}=start();await until(()=>!m.active(body));
    assert.equal(status().done,false);assert.equal(status().cells_done,0);assert.equal(status().pending,8);
  }
});

test('Stop bypasses a held child receipt, releases slot only on confirmed stop, and fences late results',async t=>{
  const {c,m,start}=setup(t),held=deferred(),stop=deferred();
  c.handler=a=>a.op==='mc.stop'?stop.promise:held.promise;
  const {status}=start();await until(()=>c.calls.length===1);
  assert.throws(()=>m.start(envelope()),{code:'busy'});
  const stopping=m.stop(body);await until(()=>c.calls.some(a=>a.op==='mc.stop'));
  assert.equal(c.calls[1].options.safetyStop,true);assert.equal(m.active(body),true);assert.equal(status().stop_unconfirmed,true);
  stop.resolve(adapter(c.calls[1],stopResult));assert.equal((await stopping).result.code,'stopped');
  assert.equal(m.active(body),false);assert.equal(status().status,'cancelled');
  const snapshot=status();held.resolve(changed(c.calls[0]));await delay(5);assert.deepEqual(status(),snapshot);
  assert.equal(c.calls.length,2);
});

test('failed Stop holds slot and allows bounded fresh explicit retries without replaying work',async t=>{
  const {c,m,start}=setup(t),held=deferred();let failures=1;
  c.handler=a=>a.op==='mc.clear_area'?held.promise:failures-->0?{source:'local',id:a.id,result:{status:'rejected',code:'paced'}}:adapter(a,stopResult);
  const {status}=start();await until(()=>c.calls.length===1);
  await m.stop(body);assert.equal(m.active(body),true);assert.equal(status().stop_unconfirmed,true);
  assert.throws(()=>m.start(envelope()),{code:'busy'});
  await m.stop(body);assert.equal(m.active(body),false);assert.equal(status().stop_unconfirmed,false);
  assert.notEqual(c.calls[1].id,c.calls[2].id);assert.equal(c.calls.filter(a=>a.op==='mc.clear_area').length,1);
});

test('Stop retry budget is bounded at eight attempts, with slot still held after exhaustion',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  c.handler=a=>a.op==='mc.clear_area'?held.promise:{source:'local',id:a.id,result:{status:'rejected',code:'paced'}};
  start();await until(()=>c.calls.length===1);
  for(let n=0;n<12;n++)await m.stop(body);
  assert.equal(c.calls.filter(a=>a.op==='mc.stop').length,8);assert.equal(m.active(body),true);
});

test('lost-effect reconnect preserves confirmed cells, waits for fresh Stop, and reconciles with NEW native IDs',async t=>{
  const {c,m,start}=setup(t),lost=deferred(),barrier=deferred();let clears=0;
  c.handler=a=>{if(a.op==='mc.stop')return barrier.promise;if(++clears===2){c.apply(a);return lost.promise;}return c.apply(a);};
  const {status}=start();await until(()=>c.calls.length===2);
  const old=c.calls[1];c.disconnect();
  assert.equal(status().status,'suspended');assert.equal(status().cells_done,1);assert.equal(status().cells[1].outcome,'unknown');
  assert.equal(m.active(body),true);assert.throws(()=>m.start(envelope()),{code:'not_found'});
  c.appear();await until(()=>c.calls.length===3);
  assert.equal(c.calls[2].op,'mc.stop');assert.notEqual(c.calls[2].route,old.route);assert.equal(c.calls[2].options.safetyStop,true);
  await delay(10);assert.equal(c.calls.length,3);assert.equal(status().cells_done,1);
  barrier.resolve(adapter(c.calls[2],stopResult));await until(()=>status().done);
  assert.equal(status().removed,7);assert.equal(status().skipped,1);assert.equal(status().cells[1].code,'already_air');
  assert.notEqual(status().cells[1].receipt.id,old.id);assert.equal(c.calls.filter(a=>a.op==='mc.query').length,0);
  assert.equal(c.calls.filter(a=>a.op==='mc.clear_area'&&key(a.args)===key(c.calls[0].args)).length,1);
  const snapshot=status();lost.resolve(changed(old));await delay(5);assert.deepEqual(status(),snapshot);
});

test('a held old-generation Stop cannot prevent a fresh-generation barrier or settle it late',async t=>{
  const {c,m,start}=setup(t),lost=deferred(),oldStop=deferred(),newStop=deferred();let stops=0;
  c.handler=a=>a.op==='mc.clear_area'?lost.promise:++stops===1?oldStop.promise:newStop.promise;
  const {status}=start();await until(()=>c.calls.length===1);c.disconnect();c.appear();await until(()=>c.calls.length===2);
  const old=c.calls[1];c.disconnect();c.appear();await until(()=>c.calls.length===3);
  const fresh=c.calls[2];assert.equal(fresh.op,'mc.stop');
  oldStop.resolve(adapter(old,stopResult));await delay(5);assert.equal(status().stop_unconfirmed,true);
  // Explicit cancellation supersedes the pending recovery barrier.
  const stop=m.stop(body);newStop.resolve(adapter(fresh,stopResult));await stop;
  assert.equal(status().status,'cancelled');assert.equal(m.active(body),false);assert.equal(c.calls.length,3);
});

test('deadline dispatches independent Stop while child receipt is held',async t=>{
  const {c,m,start}=setup(t),held=deferred();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start({deadline_s:1});await until(()=>c.calls.length===1);await until(()=>!m.active(body),1600);
  assert.equal(status().status,'deadline');assert.equal(status().done,false);assert.equal(status().cells_done,0);
  assert.equal(c.calls.length,2);assert.equal(c.calls[1].op,'mc.stop');
  held.resolve(changed(c.calls[0]));await delay(5);assert.equal(status().cells_done,0);
});

test('deadline is absolute across disconnect; expired region only Stops on fresh route',async t=>{
  const {c,m,start}=setup(t),held=deferred();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start({deadline_s:1});await until(()=>c.calls.length===1);c.disconnect();
  await until(()=>status().status==='deadline',1600);assert.equal(m.active(body),true);
  c.appear();await until(()=>!m.active(body));assert.equal(c.calls.length,2);assert.equal(c.calls[1].op,'mc.stop');
});

test('body.gone is terminal; new presence may confirm Stop but never resumes clear',async t=>{
  const {c,m,start}=setup(t),held=deferred();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start();await until(()=>c.calls.length===1);c.routes.delete(body);
  c.emit('notification',{server:'s',message:{method:'body.gone',params:{body,data:{reason:'killed'}}}});
  assert.equal(status().status,'gone');assert.equal(m.active(body),true);
  c.appear();await until(()=>!m.active(body));assert.equal(status().done,false);assert.equal(c.calls.length,2);
});

test('offline owner, changed owner, and unsolicited presence replacement cancel rather than resume',async t=>{
  for(const change of ['offline','owner','presence']) {
    const {c,m,start}=setup(t),held=deferred();c.appear();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
    const {status}=start();await until(()=>c.calls.length===1);
    if(change==='offline')c.state({pos:pos(1,2,1),owner:{online:false}});
    else if(change==='owner'){c.disconnect();c.appear(body,true,{owner:{player:'p_00000002',online:true}});}
    else c.appear();
    await until(()=>!m.active(body));assert.equal(status().done,false);assert.equal(c.calls.length,2);
    assert.equal(status().status,change==='presence'?'presence_changed':'authority_revoked');
  }
});

test('close fences late receipts, removes listeners and cancels without resume',async t=>{
  const {c,m,start}=setup(t),held=deferred();c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):held.promise;
  const {status}=start();await until(()=>c.calls.length===1);m.close();await until(()=>!m.active(body));
  assert.equal(status().status,'closed');assert.equal(c.listenerCount('notification'),0);assert.equal(c.listenerCount('status'),0);
  c.appear();held.resolve(changed(c.calls[0]));await delay(5);assert.equal(c.calls.length,2);assert.equal(status().cells_done,0);
  assert.throws(()=>m.start(envelope()),{code:'not_found'});
});

test('ordinary global send lane rechecks endpoint pacing; Stop bypasses waiting work and old receipt',async t=>{
  const {c,m,start}=setup(t);c.appear(other);
  const s=c.servers.get('s');s.connectionGap=25;s.bodyGap=40;s.lastSend=performance.now();
  const held=deferred();c.handler=a=>a.body===body&&a.op==='mc.clear_area'?held.promise:c.apply(a);
  const a=start();const b=start({body:other});await until(()=>c.calls.some(a=>a.op==='mc.clear_area'));
  const before=performance.now();await m.stop(body);
  assert.ok(performance.now()-before<25);await until(()=>b.status().done);
  const ordinary=c.calls.filter(a=>a.op==='mc.clear_area');assert.equal(c.paced,0);
  for(let i=1;i<ordinary.length;i++)assert.ok(ordinary[i].at-ordinary[i-1].at>=24);
  assert.equal(a.status().cells_done,0);assert.equal(c.calls.filter(a=>a.body===body&&a.op==='mc.clear_area').length,1);
});

test('certified local paced no-send is retried; a protocol outcome never credits cells',async t=>{
  const {c,m,start}=setup(t);let n=0;
  c.handler=a=>a.op==='mc.stop'?adapter(a,stopResult):++n===1?{source:'local',id:a.id,result:{code:'paced',status:'rejected'}}:{source:'protocol',id:a.id,error:{code:-1}};
  const {status}=start();await until(()=>!m.active(body));assert.equal(n,2);assert.equal(status().cells_done,0);assert.equal(status().done,false);
});

test('stale route poses are discarded; no sparse scan is treated as air',async t=>{
  const {c,start}=setup(t);c.appear(body,true,{pos:pos(10,10,10)});c.disconnect();c.appear(body,false);
  c.state({scan:[],near:[],owner:{online:true,stop_epoch:'default'}});
  const {initial,status}=start({max:pos(1,2,1)});
  assert.deepEqual([initial.cells[0].x,initial.cells[0].y,initial.cells[0].z],[0,2,0]);
  await until(()=>status().done);assert.equal(status().removed,8);assert.equal(status().skipped,0);
  assert.ok(c.calls.every(a=>a.op==='mc.clear_area'));
});

test('MC coordinate edges and exact 32768-cell bound validate without clamping',async t=>{
  const {m}=setup(t);
  const e=envelope({min:pos(-30000000,-2048,30000000),max:pos(-30000000,-2048,30000000),floor:-2049});
  const edge=m.start(e);await until(()=>m.status({body,job_id:edge.job_id}).done);
  assert.equal(edge.total,1);assert.deepEqual([edge.cells[0].x,edge.cells[0].y,edge.cells[0].z],[-30000000,-2048,30000000]);
  const max=m.start(envelope({min:pos(0,0,0),max:pos(31,31,31),floor:-1}));
  assert.equal(max.total,32768);await m.stop(body);
  assert.throws(()=>m.start(envelope({min:pos(0,0,0),max:pos(31,32,31),floor:-1})),{code:'invalid_region'});
});

test('a pacing clock reentry that replaces the route cannot admit an old-generation child',async t=>{
  const {c,m,start}=setup(t);let replace=true;
  c.options.now=()=>{if(replace){replace=false;c.routes.set(body,{server:'s',generation:999,capabilities:{ops:[...ops]}});}return performance.now();};
  const {status}=start();await until(()=>status().status==='suspended');
  assert.equal(c.calls.length,0);assert.equal(status().cells_done,0);assert.equal(m.active(body),true);
});

test('batched receipts reject duplicates/foreign/missing cells atomically before credit',async t=>{
  for(const alter of [e=>e.changed.pop(),e=>e.changed[1]=e.changed[0],e=>e.changed[1].pos.x=999,
    e=>e.completed=0,e=>e.changed[1].from='minecraft:stone']){
    const {c,m,start}=setup(t);
    c.handler=a=>{const r=c.apply(a);if(a.op==='mc.clear_area')alter(r.result.evidence);return r;};
    const {status}=start({max:pos(19,1,19)});await until(()=>!m.active(body));
    assert.equal(status().cells_done,0);assert.equal(status().done,false);assert.equal(status().status,'invalid_receipt');
  }
});

test('lost batch reconciles actual current cells with fresh IDs, never double credits removed cells',async t=>{
  const {c,m,start}=setup(t),held=deferred();let first=true;
  c.handler=a=>{const r=c.apply(a);if(a.op==='mc.clear_area'&&first){first=false;return held.promise;}return r;};
  const {status}=start({max:pos(19,1,19)});await until(()=>c.calls.length===1);
  const old=c.calls[0];assert.ok(old.args.z2-old.args.z>0);
  c.disconnect();assert.equal(status().cells_done,0);assert.ok(status().cells.slice(0,20).every(c=>c.outcome==='unknown'));
  c.appear();await until(()=>status().done);
  assert.equal(status().removed,380);assert.equal(status().skipped,20);assert.equal(status().cells_done,400);
  assert.equal(c.calls[1].op,'mc.stop');assert.ok(c.calls.slice(1).every(a=>a.id!==old.id));
  const final=status();held.resolve(changed(old));await delay(5);assert.deepEqual(status(),final);
});

test('retains 128 job IDs without eviction and refuses the 129th',async t=>{
  const {m,start}=setup(t),ids=[];
  for(let n=0;n<128;n++){const j=start({max:pos(0,1,0)});ids.push(j.initial.job_id);await until(()=>j.status().done);}
  assert.throws(()=>start({max:pos(0,1,0)}),{code:'capacity'});
  for(const id of ids)assert.equal(m.status({body,job_id:id}).done,true);
});
test('survival and absent creative capability keep time-budget-safe native children',async t=>{
  for(const creative of [false,undefined,'true']) {
    const {c,start}=setup(t);
    c.routes.get(body).capabilities.creative=creative;
    const {status}=start({min:pos(0,1,0),max:pos(127,1,0),deadline_s:3600});
    await until(()=>status().status==='done');
    const children=c.calls.filter(a=>a.op==='mc.clear_area');
    assert.equal(children.length,16);
    assert.ok(children.every(a=>Math.abs(a.args.x2-a.args.x)+1===8));
    assert.equal(status().removed,128);
  }
});

test('watchdog clear Stop retries keep the original epoch even after an owner epoch change',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  let epoch='default';
  c.handler=a=>{
    if(a.op!=='mc.stop')return held.promise;
    if(a.args.owner_stop_epoch!==undefined && a.args.owner_stop_epoch!==epoch)
      return adapter(a,{status:'rejected',code:'authority_revoked'});
    return c.apply(a);
  };
  const {initial,status}=start();
  await until(()=>c.calls.length===1);
  const retire=watchdogJobRetirement({clears:m},body),jobs=[{controller:'clears',id:initial.job_id}];
  const retirement=retire(jobs);
  epoch='next';
  c.state({owner:{online:true,stop_epoch:epoch}});
  await assert.rejects(retirement,/not acknowledged/);
  assert.equal(status().stop_unconfirmed,true);
  await assert.rejects(retire(jobs),/not acknowledged/);
  const stops=()=>c.calls.filter(a=>a.op==='mc.stop').map(a=>a.args);
  assert.deepEqual(stops(),[{owner_stop_epoch:'default'},{owner_stop_epoch:'default'}]);
  assert.equal((await m.stop(body)).result.code,'stopped');
  assert.deepEqual(stops().at(-1),{});
  const successor=start();
  await retire(jobs);
  assert.equal(m.active(body,successor.initial.job_id),true);
  assert.equal(stops().length,3);
  held.resolve({source:'local'});
});

test('an owner Stop that races a rejected watchdog Stop supersedes it and frees the body',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  let epoch='default';
  c.handler=a=>{
    if(a.op!=='mc.stop')return held.promise;
    if(a.args.owner_stop_epoch!==undefined && a.args.owner_stop_epoch!==epoch)
      return adapter(a,{status:'rejected',code:'authority_revoked'});
    return c.apply(a);
  };
  const {initial,status}=start();
  await until(()=>c.calls.length===1);
  const retire=watchdogJobRetirement({clears:m},body),jobs=[{controller:'clears',id:initial.job_id}];
  const retirement=retire(jobs);
  epoch='next';
  c.state({owner:{online:true,stop_epoch:epoch}});
  await assert.rejects(retirement,/not acknowledged/);
  assert.equal(status().stop_unconfirmed,true);
  c.emit('notification',{server:'s',message:{method:'body.stopped',params:{body,data:{reason:'owner_stop',stop_epoch:'next'}}}});
  assert.equal(m.active(body,initial.job_id),false);
  assert.equal(status().stop_unconfirmed,false);
  held.resolve({source:'local'});
});

test('an owner Stop seen only on reappearance supersedes a rejected watchdog Stop',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  let epoch='default';
  c.handler=a=>{
    if(a.op!=='mc.stop')return held.promise;
    if(a.args.owner_stop_epoch!==undefined && a.args.owner_stop_epoch!==epoch)
      return adapter(a,{status:'rejected',code:'authority_revoked'});
    return c.apply(a);
  };
  const {initial,status}=start();
  await until(()=>c.calls.length===1);
  const retire=watchdogJobRetirement({clears:m},body),jobs=[{controller:'clears',id:initial.job_id}];
  const retirement=retire(jobs);
  epoch='next';
  await assert.rejects(retirement,/not acknowledged/);
  assert.equal(status().stop_unconfirmed,true);
  c.appear(body,true,{owner:{stop_epoch:'next'}});
  assert.equal(m.active(body,initial.job_id),false);
  assert.equal(status().stop_unconfirmed,false);
  held.resolve({source:'local'});
});

test('a reappearance that omits stop_epoch cannot supersede an unconfirmed scoped Stop',async t=>{
  const {c,m,start}=setup(t),held=deferred();
  c.handler=a=>{
    if(a.op!=='mc.stop')return held.promise;
    return adapter(a,{status:'rejected',code:'authority_revoked'});
  };
  const {initial,status}=start();
  await until(()=>c.calls.length===1);
  c.state({owner:{online:true,stop_epoch:'default'}});
  const retire=watchdogJobRetirement({clears:m},body);
  await assert.rejects(retire([{controller:'clears',id:initial.job_id}]),/not acknowledged/);
  assert.equal(status().stop_unconfirmed,true);
  c.emit('notification',{server:'s',message:{method:'body.appeared',params:{body,data:{pos:{x:0,y:64,z:0},owner:{online:true}}}}});
  assert.equal(m.active(body,initial.job_id),true,'body stays held without epoch evidence');
  assert.equal(status().stop_unconfirmed,true);
  held.resolve({source:'local'});
});
