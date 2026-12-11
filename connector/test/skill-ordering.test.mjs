// Synthetic Adapter, real WebSocket ordering and Connector Stop admission.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector} from '../index.mjs';
import {endpoint,until,bodyId} from './endpoint.mjs';
import {deckControls} from '../../examples/aide-command-deck/controls.mjs';

test('query barrier excludes pre-result state, retains immediate post-result frame',async t=>{
  const body=bodyId(1),e=await endpoint(t,{ops:['mc.query']});
  const connector=new Connector({servers:[e.config]});t.after(()=>connector.stop());
  connector.start();await until(()=>connector.routes.has(body));
  const states=[];
  connector.on('notification',event=>{if(event.message.method==='mc.state')states.push(event.message.params);});
  let before;
  const state=(ws,x)=>({jsonrpc:'2.0',method:'mc.state',params:{body,seq:++ws.seq,at:Date.now(),data:{pos:{x,y:64,z:0},hp:20,inventory:[],owner:{player:'p_owner',online:true,stop_epoch:'epoch'},task:null,near:[],scan:[],entities:[]}}});
  e.respond=(ws,m)=>{
    ws.send(JSON.stringify(state(ws,9)));before=ws.seq;
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'queried',note:'',evidence:{what:'inventory',inventory:[]}}}));
    ws.send(JSON.stringify(state(ws,0)));
  };
  const result=await connector.act('mc.query',body,{what:'inventory'});
  await until(()=>states.length===2);
  assert.equal(connector.receiptSequence(result),before);
  const fresh=states.filter(s=>s.seq>connector.receiptSequence(result));
  assert.equal(fresh.length,1);assert.equal(fresh[0].data.pos.x,0);
  assert.equal(connector.receiptSequence({...result}),undefined,'barrier binds exact receipt object');
});

test('Deck Stop cancels skill producer and bypasses native goto pacing',async t=>{
  const body=bodyId(1),e=await endpoint(t,{ops:['mc.goto','mc.stop']});
  const connector=new Connector({servers:[e.config]});t.after(()=>connector.stop());
  connector.start();await until(()=>connector.routes.has(body));
  e.respond=(ws,m)=>{
    if(m.method==='mc.stop')ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  };
  let cancelled=false;const results=[];
  const bridge={ready:true,bodies:new Map([[body,{owner:{player:'p_owner'}}]]),states:new Map(),
    skillController:{active:()=>true,cancel:()=>{cancelled=true;}}};
  const sidecar={emit:(name,value)=>{if(name==='action.result')results.push(value);},error:()=>{}};
  const controls=deckControls({sidecar,connector,bridge,body,owner:'p_owner'});
  const pending=connector.act('mc.goto',body,{x:9,y:64,z:0});
  await until(()=>e.applications.some(m=>m.method==='mc.goto'));
  controls.action('mc.stop');
  await until(()=>results.length>0);
  assert.equal(cancelled,true);assert.equal(results[0].receipt.source,'adapter');
  assert.equal(results[0].receipt.result.code,'stopped');
  assert.equal(e.applications.filter(m=>m.method==='mc.stop').length,1);
  connector.stop();await pending;
});
