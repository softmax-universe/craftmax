import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../state.mjs';
import {DeckClient} from '../client.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('cycle cancels nascent PCM, round-robins live roster via HTTP and confirms HUD without voice submission',async()=>{
  const requests=[],logs=[],hud=[];let selected='h_pip',cancelled=0,finished=0;
  const client=new DeckClient({transport:async(url,options)=>{
    requests.push([new URL(url).pathname,options]);
    if(url.endsWith('/api/overview'))return Response.json({status:{body:selected},bodies:[
      {body:'h_pip',name:'[AI] Pip',live:true},{body:'h_gone',live:false},{body:'h_dot',name:'Dot',live:true}]});
    if(url.endsWith('/api/helper')){selected=JSON.parse(options.body).body;return Response.json({body:selected});}
    throw Error('Unexpected voice upload');
  }});
  client.capture=()=>({cancel(){cancelled++;},finish(){finished++;throw Error('Empty capture submitted');}});
  client.hud=async value=>hud.push(value);
  const s=new Session({client,log:m=>logs.push(m),hudOptions:{throttleMs:0}});
  s.device({type:'cycle_helper'});await tick();assert.equal(requests.length,0);
  s.device({type:'focus',active:true});s.device({type:'start',id:1,format:'pcm16'});
  s.device({type:'cycle_helper'});s.device({type:'commit',id:1});await tick();await tick();
  assert.equal(cancelled,1);assert.equal(finished,0);assert.equal(s.recording,null);
  assert.equal(selected,'h_dot');assert.ok(logs.includes('Switched to Dot'));
  assert.ok(hud.some(v=>v.state==='sent' && v.text==='Dot'));
  s.device({type:'cycle_helper'});await tick();await tick();assert.equal(selected,'h_pip');
  assert.ok(logs.includes('Switched to Pip'));
  assert.deepEqual(requests.filter(([p])=>p==='/api/helper').map(([,o])=>JSON.parse(o.body)),[{body:'h_dot'},{body:'h_pip'}]);
  s.close();
});
test('helper switch failures are visible and repeated gestures serialize',async()=>{
  let resolve,calls=0;const logs=[];
  const s=new Session({client:{roster:()=>{calls++;return new Promise(r=>resolve=r);},selectHelper:async()=>{throw Error('Deck HTTP 400');}},log:m=>logs.push(m)});
  s.device({type:'focus',active:true});s.device({type:'cycle_helper'});s.device({type:'cycle_helper'});
  assert.equal(calls,1);resolve({bodies:[{body:'h_pip',live:true}]});await tick();
  assert.ok(logs.includes('Helper switch failed: Deck HTTP 400'));s.close();
});
