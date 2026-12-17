import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Execute the literal production document-start script with only Swift's two
// JSON interpolations replaced. This is JS behavior proof, not native WK proof.
const swift=readFileSync(new URL('../Admission.swift',import.meta.url),'utf8');
const identity={observed:{world:'w',version:'0.1',session:'session-1'},owner:'Owner',world:'w',adapterUrl:'ws://127.0.0.1:25680',tokenFingerprint:'fp',version:'0.1'};
const script=swift.split('let script = """')[1].split('"""')[0]
  .replace('\\(identity)',JSON.stringify(Object.fromEntries(Object.entries(identity).filter(([key])=>key!=='observed')))).replace('\\(helper)',JSON.stringify(['h1']));
test('native document-start fetch fence refuses boot, mismatch, lost and stale mutations without replay',async()=>{
  let listener, calls=0, now=100;
  const window={fetch:async()=>{calls++;return {};},addEventListener:(_type,fn)=>{listener=fn;}};
  vm.runInNewContext(script,{window,Date:{now:()=>now}});
  const post=()=>window.fetch('/api/chat',{method:'POST'});
  await assert.rejects(post(),/not sent/);assert.equal(calls,0);
  await window.fetch('/api/overview');assert.equal(calls,1);
  const health={type:'health',overview:{workspace:identity,status:{connected:true,runtime_ready:true,mode:'coglet',body:'h1'},state:{data:{owner:{player:'Owner'}}}}};
  listener({detail:{...health,overview:{...health.overview,workspace:{...identity,observed:null}}}});
  await assert.rejects(post(),/not sent/);assert.equal(calls,1);
  listener({detail:health});await post();assert.equal(calls,2);
  listener({detail:{...health,overview:{...health.overview,workspace:{...identity,world:'other'}}}});
  await assert.rejects(post(),/not sent/);assert.equal(calls,2);
  listener({detail:health});listener({detail:{type:'lost'}});
  await assert.rejects(post(),/not sent/);assert.equal(calls,2);
  listener({detail:health});now+=15001;
  await assert.rejects(post(),/not sent/);assert.equal(calls,2);
  listener({detail:health});await post();assert.equal(calls,3);
  assert.equal(calls,3,'no automatic replay on reconnect');
});
