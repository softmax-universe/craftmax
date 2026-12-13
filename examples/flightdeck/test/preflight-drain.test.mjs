import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {NativeProduct,NATIVE_PRODUCT_SOURCES as sources} from '../native-product.mjs';
const corr='1'.repeat(32);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const stateWire=x=>JSON.stringify({method:'mc.state',params:{body:'h_pip',data:{x}}});
function fixture(t,{handle}) {
 const connector=new EventEmitter();connector.routes=new Map([['h_pip',{server:'paper',generation:1}]]);connector.act=async()=>({});
 let emit;const modelCalls=[];
 const product=new NativeProduct({connector,server:'paper',body:'h_pip',owner:'p_owner',
 modelPort:{async dispatch(m){modelCalls.push(m);return {kind:'llm.reply',correlation_id:m.correlation_id,payload:{reply:{action:null}}};}},
 createHost:options=>{emit=options.onOutput;return {boot:async()=>{},close(){},trace:()=>[],async event(guest,event){
 await handle({event,model:()=>emit({type:'llm.complete',guest:'product',request:{id:'2'.repeat(32),model:'minecraft-planner',correlation_id:corr,input:{prompt:'plan'}}})});}};}});
 connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
 t.after(()=>product.close());return {product,modelCalls};
}
test('preflight begins after prior observation drain and is emitted only on first dispatch', async t => {
  const entered=deferred(), drain=deferred(), stages=[];
  const f=fixture(t,{handle:async ({event,model,output})=>{
    if(event.kind==='world.observation'){entered.resolve();await drain.promise;}
    if(event.kind==='user.request')model();
    if(event.kind==='model.result'){
      if(!stages.some(s=>s.finish)) {stages.push({finish:true});model();}
    }
  }});
  const old=f.product.onAction;
  f.product.onAction=(type,data)=>{old(type,data);if(type==='turn.stage')stages.push(data);};
  const observation=f.product.deliver({source:sources.world,kind:'world.observation',seq:1,correlation_id:corr,payload:{state:{wire_json:stateWire(1)}}});
  await entered.promise;
  const chat=f.product.chat('Build',{correlation_id:corr});
  await new Promise(r=>setTimeout(r,120)); // old pump, not this turn's preflight
  const released=performance.now();drain.resolve();await observation;await chat;
  const preflight=stages.filter(s=>Object.hasOwn(s,'preflight_ms'));
  assert.equal(preflight.length,1);
  assert.ok(preflight[0].preflight_ms<performance.now()-released+5,'excludes prior pump wait');
  assert.equal(f.modelCalls.length,2);
});