import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../state.mjs';
const tick=()=>new Promise(r=>setTimeout(r,5));
test('chunked capture partials feed HUD while held; key-up commits synchronously once',async()=>{
  const hud=[],chunks=[];let partial,commits=0,cancelled=0;
  const s=new Session({hudOptions:{throttleMs:0},client:{hud:async v=>hud.push(v),capture:({onPartial})=>{
    partial=onPartial;return {append:v=>chunks.push(v),cancel:()=>cancelled++,finish:()=>{commits++;return Promise.resolve({accepted:true,text:'build tower'});}};
  }}});
  s.device({type:'focus',active:true});s.device({type:'start',id:1,format:'pcm16'});
  s.device({type:'pcm',id:1,audio:'AAAA'});partial('build tower');await tick();
  assert.deepEqual(chunks,['AAAA']);assert.ok(hud.some(v=>v.state==='partial' && v.text==='build tower'));
  assert.equal(commits,0);s.device({type:'commit',id:1});assert.equal(commits,1);
  s.device({type:'commit',id:1});await s.pending;assert.equal(commits,1);
  s.close();partial('late');await tick();assert.ok(!hud.some(v=>v.text==='late'));assert.equal(cancelled,0);
});
test('blur cancels stream including after release while admission is pending; late partial never revives HUD',async()=>{
  let signal,partial,resolve;const hud=[];
  const s=new Session({hudOptions:{throttleMs:0},client:{hud:async v=>hud.push(v),capture:options=>{
    signal=options.signal;partial=options.onPartial;return {cancel(){},finish:()=>new Promise(r=>resolve=r)};
  }}});
  s.device({type:'focus',active:true});s.device({type:'start',id:1,format:'pcm16'});s.device({type:'commit',id:1});
  s.device({type:'focus',active:false});assert.equal(signal.aborted,true);partial('late');resolve({accepted:true});await s.pending;await tick();
  assert.ok(!hud.some(v=>v.text==='late'));s.close();
});
