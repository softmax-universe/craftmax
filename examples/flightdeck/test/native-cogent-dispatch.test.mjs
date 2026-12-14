// Host transport proof: scripted Slow selection -> committed guest macro -> fenced adapter ops.
// No live LLM or Paper claim. Rust tests independently exercise actual guest validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeProduct } from '../native-product.mjs';
import { FixtureAide, config } from '../../../skills/cogent/tests/fixture.mjs';
import { Homestead } from '../../../skills/cogent/tests/homestead-fixture.mjs';

function fixture(t, { skill = 'gather-wood', params = {count:4}, interrupt, world } = {}) {
  const io = new FixtureAide();
  if (world) {
    const state = io.state.bind(io);
    io.state = () => { const s=state(); s.data.pos=world.pos; s.data.inventory=Object.entries(world.items).filter(([,count])=>count>0).map(([item,count])=>({item,count})); s.data.near=world.obs().near.map(b=>({pos:b.pos,block:b.name})); return s; };
    io.pull = async (name,{args}) => { const s=io.state(); return {status:'done',code:'queried',note:'',evidence:{what:args.what,...(args.what==='inventory'?{inventory:s.data.inventory}:args.what==='nearest_blocks'?{blocks:s.data.near}:{entities:[]})}}; };
    io.act = async (name,{args}) => { const kind=name.slice('fixture_'.length); world.calls.push({kind,...args}); return world.execute({kind,...args}); };
  }
  const connector = new EventEmitter(), events = [], calls = [];
  const advertised = ['mc.query', ...Object.keys(config.operations)];
  connector.routes = new Map([[config.body, {server:'paper',generation:1,capabilities:{ops:advertised}}]]);
  const notify = (method,data) => connector.emit('notification',{server:'paper',message:{method,params:{body:config.body,seq:++io.seq,at:io.seq*100,data}}});
  let emit, planned=false, models=0, product;
  connector.act = async (op,body,args,options) => {
    // This represents Connector's final post-callback admission, not an early check.
    if (interrupt?.at === 'admit' && op === 'mc.collect') interrupt.run(product,notify);
    const fence=options.admit();
    if (!(typeof fence==='function'?fence():fence)) return {source:'local',result:{status:'cancelled',code:'not_admitted'}};
    calls.push(op);
    const result=op==='mc.query'?await io.pull(config.query,{body,deadline_s:10,args}):await io.act(config.operations[op],{body,deadline_s:60,args});
    const state=io.state(); state.data.owner.player=config.owner;
    notify('mc.state',state.data);
    if (op === 'mc.collect' && interrupt?.at === 'receipt') interrupt.run(product,notify);
    return {source:'adapter',result};
  };
  const host={boot:async()=>({}),close(){},trace:()=>events,event:async(guest,event)=>{
    events.push(event);
    if (event.kind==='user.request') emit({guest:'product',type:'llm.complete',request:{id:'2'.repeat(32),model:'minecraft-planner',correlation_id:event.correlation_id,input:{prompt:JSON.stringify({instruction:'choose',catalog:{skills:[]}})}}});
    if (event.kind==='model.result') {
      planned=true;
      const decision=JSON.parse(event.payload.decision_json);
      emit({guest:'product',type:'minecraft.act',action:{id:'3'.repeat(32),correlation_id:event.correlation_id,args:{op:'mc.run_skill',args_json:decision.action.args_json}}});
    }
  }};
  product=new NativeProduct({connector,server:'paper',body:config.body,owner:config.owner,createHost:options=>{emit=options.onOutput;return host;},modelPort:{dispatch:async message=>{
    models++;
    assert.ok(message.payload.schema.properties.action.anyOf[1].properties.skill.enum.includes('run_skill'));
    const prompt=JSON.parse(message.payload.prompt);
    assert.ok(prompt.executable_skills.find(s=>s.id==='gather-wood'));
    return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply:{action:{skill:'run_skill',args_json:JSON.stringify({skill,params})}}}};
  }}});
  notify('body.appeared',{owner:{player:config.owner,online:true}});
  const state=io.state(); state.data.owner.player=config.owner; notify('mc.state',state.data);
  t.after(()=>product.close());
  return {product,connector,calls,events,io,planned:()=>planned,models:()=>models};
}
test('Slow run_skill emits adapter collect under FSF lease with one model call',async t=>{
  const f=fixture(t);
  await f.product.chat('Collect four wood',{correlation_id:'1'.repeat(32)});
  assert.equal(f.models(),1); assert.equal(f.planned(),true);
  assert.equal(f.io.items['minecraft:oak_log'],6, JSON.stringify(f.events));
  assert.equal(f.calls.filter(op=>op==='mc.collect').length,1);
  const receipt=JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json);
  assert.equal(receipt.source,'skill'); assert.equal(receipt.result.status,'done');
});
test('Slow selects fell-and-replant once and host emits fenced goto/dig/place',async t=>{
  const world=new Homestead().block(1,63,0,'dirt').block(1,64,0,'oak_log').block(1,65,0,'oak_log').block(1,66,0,'oak_leaves');
  world.items['minecraft:oak_sapling']=1;
  const f=fixture(t,{skill:'fell-and-replant',params:{at:{x:1,y:64,z:0}},world});
  await f.product.chat('Fell and replant this tree',{correlation_id:'1'.repeat(32)});
  assert.equal(f.models(),1);
  assert.deepEqual(world.calls.map(c=>c.kind),['goto','dig','goto','dig','place']);
  assert.equal(world.blocks.get('1,64,0'),'minecraft:oak_sapling');
  const receipt=JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json);
  assert.equal(receipt.result.code,'skill_done');
});
test('unknown installed policy name becomes clean failure, no adapter ops',async t=>{
  const f=fixture(t,{skill:'unknown'});
  await f.product.chat('Do something',{correlation_id:'1'.repeat(32)});
  assert.deepEqual(f.calls,[]);
  const receipt=JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json);
  assert.equal(receipt.result.code,'skill_refused');
});
test('steering holds macro retirement until confirmed Stop then releases lease',async t=>{
  let releaseStop, startedStop, steering;
  const stopped=new Promise(resolve=>{startedStop=resolve;});
  const hold=new Promise(resolve=>{releaseStop=resolve;});
  const f=fixture(t,{interrupt:{at:'receipt',run(product){steering=product.steer('Go home instead');}}});
  const act=f.connector.act;
  f.connector.act=async(op,...args)=>{
    if(op!=='mc.stop') return act(op,...args);
    startedStop(); await hold;
    return {source:'adapter',result:{status:'done',code:'stopped',evidence:{}}};
  };
  let settled=false;
  const chat=f.product.chat('Collect four wood',{correlation_id:'1'.repeat(32)}).finally(()=>{settled=true;});
  await stopped; await new Promise(resolve=>setImmediate(resolve));
  assert.equal(settled,false);
  assert.throws(()=>f.product.bodyBinding.acquire('slow'),/busy or unconfirmed/);
  assert.equal(f.calls.filter(op=>op==='mc.collect').length,1);
  releaseStop(); await steering; await chat;
  assert.equal(f.product.steerStop,undefined);
  assert.equal(f.product.lease,undefined);
  assert.ok(f.product.bodyBinding.acquire('slow'));
});
for(const at of ['admit','receipt']) test(`custody revoke at ${at} fences macro and prevents successors`,async t=>{
  const f=fixture(t,{interrupt:{at,run(product){product.revoke();}}});
  await assert.rejects(f.product.chat('Collect four wood',{correlation_id:'1'.repeat(32)}),/custody revoked/);
  assert.equal(f.calls.filter(op=>op==='mc.collect').length,at==='admit'?0:1);
  assert.equal(f.events.filter(e=>e.kind==='body.receipt').length,0);
});
