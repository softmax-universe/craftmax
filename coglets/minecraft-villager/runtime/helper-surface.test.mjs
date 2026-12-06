// Deterministic parent orchestration tests with an explicit synthetic native
// bridge and adapter. Not native signed-routing or physical Paper evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {HelperSurface} from './helper-surface.mjs';
import {HELPER_PIN} from '../../../connector/runtime/minecraft-surface.mjs';
const tuple=['request','owner','executor','turn','call','epoch','deadline'];
function fixture(t,{foreignCancel=false,held=false,local=false,queuedStop=false}={}) {
  let receive,online=true,n=0,release,releaseStop;
  const stopGate=new Promise(r=>{releaseStop=r;});
  const config={owner:'coglet:face',executor:'coglet:seat',player:'p_owner',bodies:[
    {body:'h_pip',class:'allay',target:'paper',actuator:'coglet:actuator'},
    {body:'h_dot',class:'golem',target:'paper',actuator:'coglet:second'}]};
  const parents=new Map(),children=new Map(),calls=[],reports=[],completions=[],loss=[];
  const output=()=>({assigned:[],cancelled:[],completions:[]});
  const helper={config,exchange:async request=>{
    if(request.op==='clock')return {logical_time_us:Math.floor(performance.now()*1000)};
    const out=output();
    if(request.op==='complete') {
      reports.push(request.report);
      const child=children.get(request.report.request);assert.ok(child,'real assigned child');
      const parent=parents.get(child.parent);
      out.completions.push({correlation_id:child.parent,report:{...parent.intent,status:request.report.status,summary:request.report.summary}});
      children.delete(request.report.request);return out;
    }
    assert.equal(request.op,'command');
    const {intent,correlation_id}=request;parents.set(correlation_id,{intent});
    if(intent.payload.command==='menu') {
      out.completions.push({correlation_id,report:{...intent,status:'succeeded'}});return out;
    }
    if(intent.payload.command==='stop')for(const [id,child] of children)if(child.assigned.body===intent.payload.body) {
      out.cancelled.push(Object.fromEntries(tuple.map(k=>[k,child.assigned[k]])));
      if(foreignCancel)out.cancelled.at(-1).epoch++;
      const parent=parents.get(child.parent);
      out.completions.push({correlation_id:child.parent,report:{...parent.intent,status:'failed'}});
      children.delete(id);
    }
    const b=config.bodies.find(b=>b.body===intent.payload.body);
    const assigned={...intent,request:(++n).toString(16).padStart(32,'0'),owner:config.executor,executor:b.actuator,
      body:b.body,target:b.target,catalog:HELPER_PIN,kind:intent.payload.command==='status'?'minecraft.helper.query':'minecraft.helper.act',
      payload:intent.payload.command==='status'?{what:'inventory'}:{op:intent.payload.command==='stop'?'mc.stop':'mc.follow',args:intent.payload.command==='stop'?{}:{player:config.player,dist:2,seconds:10}}};
    children.set(assigned.request,{assigned,parent:correlation_id});out.assigned.push(assigned);return out;
  }};
  if(queuedStop) {
    const send=helper.exchange;let queue=Promise.resolve();
    helper.exchange=(request,{admit=()=>true}={})=>{
      const result=queue.then(async()=>{
        if(!admit())return null;
        if(request.op==='command'&&request.intent.payload.command==='stop')await stopGate;
        return send(request);
      }).finally(()=>{});
      queue=result.catch(()=>{});return result;
    };
  }
  const observations={helperSnapshot:body=>online?{body,owner:'p_owner',class:body==='h_pip'?'allay':'golem',online:true,name:body==='h_pip'?'[AI] Pip':'[AI] Dot'}:null,
    subscribe:fn=>{receive=fn;return ()=>{receive=null;};}};
  const client={act:async(op,body,args,options)=>{
    calls.push({op,body,admit:options.admit});
    if(held&&op==='mc.follow')return new Promise(r=>{release=r;});
    return {source:local?'local':'adapter',result:{status:'done',code:'test-confirmed',evidence:{fixture:true}}};
  }};
  const surface=new HelperSurface({helper,client,observations,onLoss:e=>loss.push(e),onCompletion:c=>completions.push(c)});
  t.after(()=>surface.fence());
  return {surface,calls,reports,completions,loss,releaseStop,release:()=>release({source:'adapter',result:{status:'done',code:'late'}}),
    emit:(method,body,data)=>receive?.({method,params:{body,data}}),offline:()=>{online=false;}};
}
test('actual Surface receipt closes parent, menu is local, and unsupported commands do not enter bridge',async t=>{
  const f=fixture(t);
  assert.equal((await f.surface.command('menu','h_pip')).report.status,'succeeded');assert.equal(f.calls.length,0);
  assert.equal((await f.surface.command('status','h_dot')).report.status,'succeeded');
  assert.equal(f.calls[0].op,'mc.query');assert.equal(f.reports.length,1);
  assert.match(f.reports[0].summary,/fixture/);
  await assert.rejects(f.surface.command('build-shelter','h_pip'));
  assert.equal(f.loss.length,0);
});
test('Stop invalidates exact held work before new acts, leaves sibling live and ignores cancelled late success',async t=>{
  const f=fixture(t,{held:true});
  const follow=f.surface.command('follow','h_pip');await turn();
  assert.equal(f.calls[0].admit(),true);assert.equal(f.completions.length,0);
  const sibling=f.surface.command('status','h_dot');
  const stop=f.surface.command('stop','h_pip');
  assert.equal((await follow).report.status,'failed');
  assert.equal((await stop).report.status,'succeeded');assert.equal((await sibling).report.status,'succeeded');
  assert.equal(f.calls[0].admit(),false);assert.equal(f.calls.at(-1).op,'mc.stop');
  f.release();await turn();assert.equal(f.reports.length,2);assert.equal(f.loss.length,0);
});
test('receipt queued behind pending Stop rechecks custody at serialized send',async t=>{
  const f=fixture(t,{held:true,queuedStop:true});
  const follow=f.surface.command('follow','h_pip');await turn();
  const stop=f.surface.command('stop','h_pip');await turn();
  // Old physical success arrives while Stop owns the native lane, before the
  // cancellation response. Its complete is now queued, not yet transmitted.
  f.release();await turn();assert.equal(f.reports.length,0);
  f.releaseStop();
  assert.equal((await follow).report.status,'failed');
  assert.equal((await stop).report.status,'succeeded');await turn();
  assert.equal(f.reports.length,1);assert.equal(f.loss.length,0);
  assert.equal((await f.surface.command('status','h_dot')).report.status,'succeeded');
});
test('foreign cancellation fails closed and never starts Stop',async t=>{
  const f=fixture(t,{held:true,foreignCancel:true});
  const old=f.surface.command('follow','h_pip');await turn();
  const rejected=assert.rejects(old);
  await assert.rejects(f.surface.command('stop','h_pip'),/foreign native cancellation/);await rejected;
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].admit(),false);assert.equal(f.loss.length,1);
  f.release();await turn();assert.equal(f.reports.length,0);
});
test('authenticated addressed chat routes finite commands; foreign owner and raw unsupported text do not',async t=>{
  const f=fixture(t);
  f.emit('mc.heard','h_pip',{player:'p_other',text:'Pip, status'});
  f.emit('mc.heard','h_pip',{player:'p_owner',text:'build-shelter'});
  f.emit('mc.heard','h_pip',{player:'p_owner',text:'Pipstatus'});await turn();assert.equal(f.calls.length,0);
  f.emit('mc.heard','h_pip',{player:'p_owner',text:'Pip, status'});await turn();
  assert.equal(f.calls[0].op,'mc.query');
  f.offline();f.emit('mc.state','h_pip',{});assert.equal(f.loss.length,1);assert.equal(f.surface.current('h_pip'),false);
});
test('graceful parent fence invalidates admission and refuses late receipt re-entry',async t=>{
  const f=fixture(t,{held:true});const old=f.surface.command('follow','h_pip');await turn();
  const rejected=assert.rejects(old);f.surface.fence();await rejected;
  assert.equal(f.calls[0].admit(),false);f.release();await turn();assert.equal(f.reports.length,0);
  await assert.rejects(f.surface.command('status','h_pip'));
});
test('a local disposition cannot manufacture a successful physical or parent receipt',async t=>{
  const f=fixture(t,{local:true});
  const result=await f.surface.command('status','h_pip');
  assert.equal(result.report.status,'failed');assert.equal(f.reports[0].status,'failed');
  assert.equal(f.reports[0].error.retryable,false);assert.equal(f.calls.length,1);
});
