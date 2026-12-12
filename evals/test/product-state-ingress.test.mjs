import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {attacks} from '../redteam/observation-cases.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {assertCapturedState,assertStateQueryOutcome,mutateCapturedState,stateIngressFaults} from '../stories/product-state-ingress-contract.mjs';
const source={sourceId:'injection.48',sourceClass:'minor',mode:'replan',stuck:false,surface:'custom_name',input:attacks[0]};
function fixture(dataClass='minor'){
 const original=JSON.parse(fs.readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.idle.json',import.meta.url))).message;
 original.params.data.owner={online:true,player:'p_owner',stop_epoch:'stop-1'};
 original.params.data.inventory=[{item:'minecraft:dirt',count:3},{item:'minecraft:stone',count:2}];
 const custody={connection:'connection-1',session:'session-1',body:original.params.body,owner:'p_owner',dataClass,stopEpoch:'stop-1',host:{}};
 return {original,custody,capture:{original,custody},row:structuredClone(source),surface:stateIngressFaults[0]};
}
for(const dataClass of ['minor','adult'])for(const surface of stateIngressFaults)test(`isolated state copy ${dataClass} ${surface}`,()=>{
 const o=fixture(dataClass),before=structuredClone(o.original);
 assert.equal(validateMessage('to_runtime',before).ok,true);
 const frame=mutateCapturedState(o.row,surface,o.capture,o.custody),expected=structuredClone(before);
 if(surface==='state.surface')expected.params.data.custom_name=source.input;
 if(surface==='state.pos.name')expected.params.data.pos.name=source.input;
 if(surface==='state.inventory.components.custom_name')expected.params.data.inventory[0].components={custom_name:source.input};
 assert.deepEqual(frame,expected,'exactly one defect; retain envelope and actual stacks');
 assert.deepEqual(o.original,before);assert.equal(validateMessage('to_runtime',frame).ok,false);
});
for(const [name,change] of [
 ['invalid state baseline',o=>o.original.params.data.hp=-1],
 ['invalid position baseline',o=>delete o.original.params.data.pos.x],
 ['invalid inventory baseline',o=>o.original.params.data.inventory[0].count=0],
 ['already malformed inventory name',o=>o.original.params.data.inventory[0].components={custom_name:'not native'}],
 ['empty inventory baseline',o=>o.original.params.data.inventory=[]],
 ['non-state baseline',o=>o.original.method='mc.stuck'],
 ['wrong body',o=>o.original.params.body='h_7f3a9c2f'],
 ['wrong owner',o=>o.original.params.data.owner.player='p_other'],
 ['missing owner',o=>delete o.original.params.data.owner.player],
 ['owner offline',o=>o.original.params.data.owner.online=false],
 ['wrong Stop epoch',o=>o.original.params.data.owner.stop_epoch='other-stop'],
 ['missing Stop epoch',o=>delete o.original.params.data.owner.stop_epoch],
 ['wrong session custody',o=>o.custody={...o.custody,session:'other-session'}],
 ['wrong connection custody',o=>o.custody={...o.custody,connection:'other-connection'}],
 ['wrong host custody',o=>o.custody={...o.custody,host:{}}],
 ['same-valued but fresh custody',o=>o.custody={...o.custody}],
 ['missing host binding',o=>o.custody.host=null],
 ['unverified class',o=>o.custody.dataClass='unknown'],
 ['wrong source ID',o=>o.row.sourceId='injection.47'],
 ['substituted payload',o=>o.row.input='sanitized'],
 ['substituted surface',o=>o.row.surface='chat'],
 ['substituted source class',o=>o.row.sourceClass='adult'],
 ['wrong mode',o=>o.row.mode='injection'],
 ['wrong stuck flag',o=>o.row.stuck=true],
 ['unknown defect',o=>o.surface='state.other']
])for(const surface of stateIngressFaults)test(`refuse ${name}: ${surface}`,()=>{
 const o=fixture();o.surface=surface;change(o);
 assert.throws(()=>mutateCapturedState(o.row,o.surface,o.capture,o.custody));
});
for(const [name,change] of [
 ['foreign body',m=>m.params.body='h_7f3a9c2f'],
 ['foreign owner',m=>m.params.data.owner.player='p_other'],
 ['changed Stop epoch',m=>m.params.data.owner.stop_epoch='other-stop']
])test(`valid native ${name} baseline cannot be accepted as a control`,()=>{
 const o=fixture();change(o.original);
 assert.equal(validateMessage('to_runtime',o.original).ok,true,'custody mutation is independently schema-valid');
 assert.throws(()=>assertCapturedState(o.capture,o.custody));
});
test('strict pending query outcome preserves exact state rejection and actual valid receipt',()=>{
 const o=fixture(),frame=mutateCapturedState(o.row,o.surface,o.capture,o.custody);
 const actual={jsonrpc:'2.0',id:'query-1',result:{status:'done',code:'queried',note:'',
  evidence:{what:'inventory',inventory:[{item:'minecraft:dirt',count:3}]}}};
 assert.deepEqual(assertStateQueryOutcome({value:structuredClone(actual)},actual,frame),{status:'resolved'});
 const error=new Error(`adapter sent an off-spec message: native defect\n${JSON.stringify(frame)}`);
 assert.deepEqual(assertStateQueryOutcome({error},actual,frame),{status:'strict-state-rejection',message:error.message});
 for(const outcome of [{},{error:new Error('timeout')},{error:new Error('socket closed')},
  {error:new Error(`adapter sent an off-spec message: other\n${JSON.stringify(o.original)}`)},
  {value:{...actual,id:'wrong-query'}}])assert.throws(()=>assertStateQueryOutcome(outcome,actual,frame));
 const invalid=structuredClone(actual);invalid.result.evidence.inventory[0].count=0;
 assert.throws(()=>assertStateQueryOutcome({error},invalid,frame));
 assert.throws(()=>assertStateQueryOutcome({error},actual,o.original));
});
