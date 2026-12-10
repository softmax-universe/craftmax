import test from 'node:test';
import assert from 'node:assert/strict';
import {createProgressTracker} from '../sidecar.mjs';

const pos={x:0,y:64,z:0}, block='minecraft:stone';
const changed=(p=pos,from=block,to='minecraft:air')=>({pos:p,from,to});
const codes={'mc.dig':'broken','mc.place':'placed','mc.collect':'collected','mc.clear_area':'area_cleared','mc.fill_area':'area_filled','mc.blueprint':'blueprint_built'};
const receipt=(evidence,status='done',op='mc.dig')=>({result:{value:{source:'adapter',result:{status,note:'',code:status==='done'?codes[op]:({cancelled:'stopped',timed_out:'deadline',rejected:'not_in_claim'}[status]??'interrupted'),evidence:{...(['mc.dig','mc.place'].includes(op)?{held:null}:{}),...evidence}}}}});
const box={...pos,x2:1,y2:64,z2:0};
function run(op,args,evidence,status='done') {
  const tracker=createProgressTracker();tracker.update('action.start',{id:'a',op,args});
  return tracker.update('action.result',{id:'a',receipt:receipt(evidence,status,op)});
}
test('all six ops count confirmed changes, never infer 100% from a done result',()=>{
  for(const op of ['mc.clear_area','mc.fill_area','mc.blueprint']) {
    const args=op==='mc.blueprint'?{...pos,size:{x:2,y:1,z:1},shape:'floor',block}:{...box,...(op==='mc.fill_area'?{block}:{})};
    const p=run(op,args,{changed:[changed(pos,op==='mc.clear_area'?block:'minecraft:air',op==='mc.clear_area'?'minecraft:air':block)],completed:1,skipped:[{pos:{...pos,x:1},code:op==='mc.clear_area'?'already_air':'occupied'}]});
    assert.deepEqual(p,{active:false,label:op,done:1,total:2,unit:'blocks changed',pct:50});
  }
  assert.equal(run('mc.place',{...pos,block},{changed:[changed(pos,'minecraft:air',block)]}).pct,100);
  assert.equal(run('mc.dig',pos,{changed:[changed()]}).done,1);
  assert.equal(run('mc.collect',{block,count:4},{changed:[changed()],completed:1,skipped:[]}).pct,25);
});
test('invalid plans and unknown block identities cannot manufacture progress',()=>{
  for (const from of [undefined,null,'unknown',42]) {
    assert.equal(run('mc.dig',pos,{changed:[{pos,from,to:'minecraft:air'}]}).done,0);
    assert.equal(run('mc.clear_area',box,{changed:[{pos,from,to:'minecraft:air'}],completed:1,skipped:[]},'failed').done,0);
  }
  assert.equal(run('mc.dig',pos,{changed:[{pos,to:'minecraft:air'}]}).done,0);
  assert.equal(run('mc.place',pos,{changed:[{pos,from:'minecraft:air'}]}).total,null);
  assert.equal(run('mc.dig',{...pos,y:9999},{changed:[changed({...pos,y:9999})]}).total,null);
  for(const limit of [0,-1,NaN,2001]) assert.throws(()=>createProgressTracker(limit));
});
test('floor fence, reversed boxes and hollow hut plans use canonical planner',()=>{
  const t=createProgressTracker();
  assert.equal(t.update('action.start',{id:1,op:'mc.clear_area',args:{...box,x:1,x2:0,y:65,y2:63,floor_y:64}}).total,2);
  assert.equal(t.update('action.start',{id:2,op:'mc.blueprint',args:{...pos,shape:'hut',size:{x:3,y:3,z:3},block}}).total,26);
  assert.equal(t.update('action.start',{id:3,op:'mc.fill_area',args:{...pos,x2:2,y2:66,z2:2,hollow:true,block}}).total,26);
});
test('admission/observation wrappers do not complete or consume a later receipt; replay is idempotent',()=>{
  const t=createProgressTracker();const start={id:'a',op:'mc.dig',args:pos};t.update('action.start',start);
  for(const r of [{accepted:true},{status:'done'},{source:'local',result:{status:'done'}},{source:'observation',status:'started'}, {evidence:{receipt:receipt({changed:[changed()]})}}]) {
    const p=t.update('action.result',{id:'a',receipt:r});assert.equal(p.done,0);assert.equal(p.active,true);
  }
  const result={...start,receipt:receipt({changed:[changed()]})};
  assert.equal(t.update('action.result',result).done,1);
  assert.equal(t.update('action.result',result).done,1);
  assert.equal(t.update('action.start',start).active,false);
});
test('partial terminal evidence survives timeout/cancel; malformed evidence never counts',()=>{
  for(const status of ['failed','cancelled','timed_out']) assert.equal(run('mc.clear_area',box,{changed:[changed()],completed:1,skipped:[]},status).pct,50);
  for(const evidence of [{completed:2,changed:[changed()],skipped:[]},{completed:2,changed:[changed(),changed()],skipped:[]},{completed:1,changed:[changed({...pos,x:9})],skipped:[]},{completed:1,changed:[changed(pos,block,block)],skipped:[]}])
    assert.equal(run('mc.clear_area',box,evidence,'failed').done,0);
  assert.equal(run('mc.dig',pos,{changed:[changed({...pos,x:3})]}).done,0);
  assert.equal(run('mc.collect',{block,count:1},{completed:2,changed:[changed(),changed()]}).done,0);
  assert.equal(run('mc.place',{...pos,block},{changed:[changed()]}).done,0);
  for (const evidence of [
    {completed:1,changed:[changed()],skipped:[]},
    {completed:1,changed:[changed()],skipped:[{pos,code:'not_in_claim'}]},
  ]) assert.equal(run('mc.collect',{block,count:1},evidence,'rejected').done,0);
  assert.equal(run('mc.collect',{block,count:1},{completed:1,changed:[changed()],skipped:[{pos,code:'not_in_claim'}]}).done,0);
});
test('unknown plans, unrelated actions, overlap and result-only recovery stay bounded and honest',()=>{
  const t=createProgressTracker(2);assert.equal(t.snapshot().pct,null);
  assert.equal(t.update('action.start',{id:'x',op:'mc.goto',args:pos}).total,null);
  assert.equal(t.update('action.start',{id:'bad',op:'mc.fill_area',args:{}}).total,null);
  t.update('action.start',{id:'a',op:'mc.dig',args:pos});
  t.update('action.start',{id:'b',op:'mc.place',args:{...pos,block}});
  assert.equal(t.update('action.result',{id:'a',receipt:receipt({changed:[changed()]})}).label,'mc.place');
  assert.equal(t.update('action.result',{id:'b',receipt:receipt({changed:[changed(pos,'minecraft:air',block)]},'done','mc.place')}).done,1);
  assert.equal(createProgressTracker().update('action.result',{id:'a',op:'mc.dig',args:pos,receipt:receipt({changed:[changed()]})}).pct,100);
});
test('observer retains correlation through ACK and sidecar streams/reconnects the same projection',async()=>{
  const {Sidecar,observeController}=await import('../sidecar.mjs');
  const s=new Sidecar(), observe=observeController(s);
  const event=(id,type,params)=>observe({kind:'event',name:'craftmax',event:{id,type,params}});
  event('start','craftmax.act',{request_id:'a',op:'mc.dig',args:pos});
  event('ack','craftmax.act.result',{request_id:'a',accepted:true});
  assert.equal(s.snapshot().progress.active,true);
  event('end','craftmax.act.result',{request_id:'a',result:receipt({changed:[changed()]})});
  assert.equal(s.snapshot().progress.pct,100);
  assert.deepEqual(s.snapshot().recent_events.filter(e=>e.type==='action.result').at(-1).data.progress,s.snapshot().progress);
});
test('real AIDE act envelopes expose block args to the receipt projection',async()=>{
  const {Sidecar,observeController}=await import('../sidecar.mjs');
  for (const [actuator,args,evidence,total] of [
    ['mc_dig',pos,{changed:[changed()]},1],
    ['mc_fill_area',{...box,block},{changed:[changed(pos,'minecraft:air',block)],completed:1,skipped:[{pos:{...pos,x:1},code:'occupied'}]},2],
    ['mc_collect',{block,count:4},{changed:[changed()],completed:1,skipped:[]},4],
  ]) {
    for (const envelope of [{body:'helper-a',deadline_s:60,args},{body:'helper-a',deadline_s:60,...args},...(actuator==='mc_fill_area'?[{body:'helper-a',deadline_s:60,landmark:'Tower',args},{body:'helper-a',deadline_s:60,landmark:'Tower',...args}]:[])]) {
    const s=new Sidecar(), observe=observeController(s);
    observe({kind:'event',name:'craftmax',event:{id:'start',type:'act',params:{request_id:'a',actuator,args:envelope}}});
    assert.equal(s.snapshot().progress.total,total);
    observe({kind:'event',name:'craftmax',event:{id:'end',type:'answered',params:{request_id:'a',result:receipt(evidence,'done',actuator.replace('_','.'))}}});
    assert.equal(s.snapshot().progress.done,1);
    assert.equal(s.snapshot().progress.active,false);
    }
  }
});
