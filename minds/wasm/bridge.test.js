import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {decode,encode,run,effect} from './bridge.js';
import {initialMemory,step} from '../core/index.js';

const body='h_test',event={kind:'job.start',body,payload:{id:'job',kind:'haul',params:{from:{x:-6,y:78,z:0},to:{x:6,y:78,z:0}}}};
function input(value){return encode([{kind:'craftmax.replay',payload:{json:JSON.stringify(value)}}]);}

test('CBOR frozen profile roundtrips exact UTF-8, lengths, integers and nested values',()=>{
  for(const value of [0,23,24,255,256,65535,65536,4294967296,-1,-256,false,true,null,'dirt 🧱',[],{},
    {zz:1,a:2,'é':'minecraft:dirt'},['x'.repeat(256),Number.MAX_SAFE_INTEGER]]) assert.deepEqual(decode(encode(value)),value);
  assert.equal(encode({zz:1,a:2}),'a2616102627a7a01');
});
test('CBOR rejects truncation, trailing bytes, floats, bytes, tags, indefinite and duplicate maps',()=>{
  for(const hex of ['','18','0000','f93c00','4100','c000','9f00ff','a2616100616101']) assert.throws(()=>decode(hex));
  for(const value of [1.5,NaN,Infinity,undefined]) assert.throws(()=>encode(value));
});
test('bridge persists exact reducer output and stages matching typed actions',()=>{
  let saved;const emitted=[];
  globalThis.hostRead=()=>null;globalThis.hostSave=(memory,output)=>{saved={memory:JSON.parse(memory),output:JSON.parse(output)};};
  globalThis.hostEmit=hex=>emitted.push(decode(hex));
  run(input({event,initial:initialMemory(body)}),0,100);
  const expected=step(event,initialMemory(body));
  assert.deepEqual(saved.output,expected);assert.deepEqual(saved.memory,expected.memory);
  assert.deepEqual(emitted,expected.actions.map(a=>effect(a,100)));
});
test('bridge reloads persisted memory, not an initial-memory override',()=>{
  let memory=step(event,initialMemory(body)).memory,output;
  globalThis.hostRead=()=>JSON.stringify(memory);globalThis.hostSave=(m,o)=>{output=JSON.parse(o);};globalThis.hostEmit=()=>{};
  const receipt={kind:'mc.result',body,correlation_id:memory.inFlight.action.correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}};
  run(input({event:receipt,initial:{broken:true}}),1,200);
  assert.deepEqual(output,step(receipt,memory));
});
test('bridge missing continuation, wrong event envelope and model actions fail closed',()=>{
  globalThis.hostRead=()=>null;globalThis.hostSave=()=>assert.fail('must not save');globalThis.hostEmit=()=>assert.fail('must not stage');
  assert.throws(()=>run(input({event}),1,0),/missing persisted/);
  assert.throws(()=>run(encode([]),0,0),/one replay/);
  assert.throws(()=>run(input({event}),0,0),/missing initial/);
  const memory=step(event,initialMemory(body)).memory;
  globalThis.hostRead=()=>JSON.stringify(memory);globalThis.hostEmit=()=>{};
  const failed={kind:'mc.result',body,correlation_id:memory.inFlight.action.correlation_id,payload:{status:'failed',code:'killed'}};
  assert.throws(()=>run(input({event:failed}),1,0),/live model path forbidden/);
});
test('committed evidence tape replays every AIDE/Paper output through current core',()=>{
  const path=new URL('../../docs/evidence/wasm-spike/haul-aide.json.gz',import.meta.url);
  const tape=JSON.parse(gunzipSync(readFileSync(path)));let memory=tape.initial;
  assert.equal(tape.provenance.liveModels,0);assert.equal(tape.provenance.verifiedZeroExits,tape.rows.length);
  for(const row of tape.rows){const out=step(row.event,memory);assert.deepEqual(out,row.output);memory=out.memory;}
  assert.equal(memory.job.status,'done');assert.equal(memory.job.moved,640);assert.equal(memory.job.total,640);
});
