import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector} from '../index.mjs';
import {registration} from '../capability-catalog.mjs';
import Ajv from 'ajv/dist/2020.js';
import {validateMessage} from '../../driver/src/schema.mjs';
import {endpoint,until,bodyId} from './endpoint.mjs';

const body=bodyId(1),pos={x:2,y:77,z:0};
const state=powered=>({block:'minecraft:observer',powered,
  state:`minecraft:observer[facing=north,powered=${powered}]`});
const receipt=args=>({status:'done',code:'interacted',note:'',evidence:
  Object.hasOwn(args,'open') ? {pos,open:args.open,changed:0}
    : {pos,action:args.action??'toggle',before:state(false),after:state(true),changed:1}});

async function setup(t) {
  const e=await endpoint(t,{ops:['mc.interact'],limits:{actions_per_s_body:1000,actions_per_s_connection:1000}});
  e.respond=(ws,m)=>{
    const checked=validateMessage('to_adapter',m);assert.equal(checked.ok,true,checked.errors.join('\n'));
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:receipt(m.params.args)}));
  };
  let now=0;
  const c=new Connector({servers:[e.config],minIntervalMs:1,now:()=>now});
  t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  return {c,e,advance:()=>{now+=100;}};
}

test('interact AIDE catalog preserves flat/nested selectors and rejects open plus action',()=>{
  const c={routes:new Map([[body,{capabilities:{ops:['mc.interact']}}]])};
  const tool=registration(c).actuators.find(a=>a.name==='mc_interact');
  assert.ok(tool);
  assert.equal(JSON.stringify(tool.args).includes('$ref'),false);
  const valid=new Ajv({strict:false}).compile(tool.args);
  for(const args of [pos,{...pos,open:true},{...pos,open:false},
    ...['toggle','pulse','ignite'].map(action=>({...pos,action}))]) {
    for(const envelope of [{body,...args},{body,deadline_s:10,args}])
      assert.equal(valid(envelope),true,JSON.stringify(valid.errors));
  }
  for(const args of [{...pos,open:false,action:'ignite'},{...pos,action:'use'},
    {...pos,open:true,action:'toggle'},{x:2,z:0},{...pos,extra:1}]) {
    for(const envelope of [{body,...args},{body,deadline_s:10,args}])
      assert.equal(valid(envelope),false,JSON.stringify(envelope));
  }
});

test('real connector socket forwards modern/default requests unchanged and retains legacy gate receipts',async t=>{
  const {c,e,advance}=await setup(t);
  for(const args of [pos,...['toggle','pulse','ignite'].map(action=>({...pos,action})),
    {...pos,open:true},{...pos,open:false}]) {
    advance();const out=await c.act('mc.interact',body,args);
    assert.equal(out.source,'adapter');assert.deepEqual(out.result,receipt(args));
    assert.deepEqual(e.applications.at(-1).params.args,args);
    if(!Object.hasOwn(args,'open'))assert.equal(out.result.evidence.action,args.action??'toggle');
  }
  assert.equal(e.applications.length,6);
});

test('invalid interaction selectors never reach connector wire',async t=>{
  const {c,e,advance}=await setup(t);
  for(const args of [{...pos,open:false,action:'ignite'},{...pos,action:'use'},
    {...pos,action:null},{...pos,y:77.5},{...pos,unexpected:true}]) {
    advance();const out=await c.act('mc.interact',body,args);
    assert.equal(out.source,'local');assert.equal(out.result.code,'bad_args');
  }
  assert.equal(e.applications.length,0);
});

test('partial interaction interruption retains attempted evidence on the wire',async t=>{
  const {c,e,advance}=await setup(t);
  const result={status:'failed',code:'interrupted',note:'interaction may have partially committed: not_in_claim',
    evidence:{pos,action:'toggle',before:state(false),attempted:1}};
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  advance();const out=await c.act('mc.interact',body,pos);
  assert.equal(out.source,'adapter');assert.deepEqual(out.result,result);
});

test('modern interact receipts are validated before publication, not downgraded to legacy evidence',async t=>{
  const {c,e,advance}=await setup(t);
  e.respond=(ws,m)=>{
    const result=receipt(m.params.args);delete result.evidence.after.state;
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  };
  advance();const out=await c.act('mc.interact',body,{...pos,action:'ignite'});
  assert.equal(out.source,'local');
  assert.equal(out.result.code,'disconnected');
  assert.notEqual(out.result.status,'done');
  assert.equal(e.applications.length,1);
});
