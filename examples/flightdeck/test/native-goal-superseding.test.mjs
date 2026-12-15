// Node transport/guest-commit fixtures, not live-model or Paper proof.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { until } from '../../../connector/test/endpoint.mjs';
const deferred = () => Promise.withResolvers();
const reply = (text, mode='start') => ({kind:'llm.reply',payload:{reply:{face_reply:{kind:'ack',text:'Got it!'},route_slow:{mode,intent:text,context_hint:''}}}});
const chatReply = () => ({kind:'llm.reply',payload:{reply:{face_reply:{kind:'answer',text:'Hello!'}}}});
async function fixture(t, dispatch, handle) {
  const directory = mkdtempSync(join(tmpdir(),'goal-replacement-'));
  const connector = new EventEmitter(), events=[], calls=[], errors=[];
  connector.routes = new Map([['h_pip',{server:'paper',generation:1}]]);
  let stop;
  connector.act = async (op,body,args,options) => {
    calls.push({op,args});
    if (op === 'mc.follow') { const hold=deferred(); stop=()=>hold.resolve({source:'adapter',result:{status:'cancelled'}}); return hold.promise; }
    if (op === 'mc.stop') stop?.();
    return {source:'adapter',result:{status:'done',code:op === 'mc.stop' ? 'stopped' : 'ok'}};
  };
  const deck = await nativeDeck({env:{LLM_MODEL:'test'},directory,connector,body:'h_pip',owner:'p_owner',
    sidecar:{thread:'goal',view:{},emit(){},projectPresence(){},error(e){errors.push(e);}},
    modelPort:{dispatch},createHost:({onOutput})=>({boot:async()=>{},close(){},trace:()=>[],
      async event(guest,event) { events.push(event); await handle?.(event,onOutput); }})});
  t.after(async()=>{stop?.();await deck.close();rmSync(directory,{recursive:true,force:true});});
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',seq:1,data:{name:'Pip',owner:{player:'p_owner',online:true}}}}});
  return {deck,events,calls,errors};
}
test('new Build start supersedes active Follow and stops it before planning the house',async t=>{
  const f=await fixture(t,async m=>reply(JSON.parse(m.payload.prompt).request.intent), (e,output)=>{
    if(e.kind==='user.request') output({type:'minecraft.act',guest:'product',action:{id:'3'.repeat(32),correlation_id:e.correlation_id,args:{op:'mc.follow',args_json:'{"dist":3,"seconds":60}'}}});
  });
  await f.deck.controls.chat('Follow me');
  await until(()=>f.calls.some(c=>c.op==='mc.follow'));
  await f.deck.controls.chat('Build a house right here with spacious rooms and tall ceilings');
  await until(()=>f.events.some(e=>e.kind==='user.steer'));
  const steer=f.events.find(e=>e.kind==='user.steer');
  assert.equal(steer.payload.supersede,true);
  assert.match(steer.payload.text,/Build a house/);
  assert.doesNotMatch(steer.payload.text,/Follow me/);
  await until(()=>f.calls.some(c=>c.op==='mc.stop'));
  assert.equal(f.calls.find(c=>c.op==='mc.follow').args.seconds,5);
  assert.equal(f.calls.filter(c=>c.op==='mc.follow').length,1);
  assert.deepEqual(f.errors,[]);
});
test('late old Follow concierge completion never drains after a newer Build handoff',async t=>{
  const held=deferred(),entered=deferred();
  const f=await fixture(t,async m=>{
    const prompt=JSON.parse(m.payload.prompt), text=prompt.request.intent;
    if (text === 'Make the ceilings taller') {
      assert.equal(prompt.goal, 'Build a house');
      assert.ok(!JSON.stringify(prompt.exchanges).includes('Follow me'));
    }
    if(text==='Follow me') {entered.resolve();return held.promise;}
    return reply(text);
  });
  const old=f.deck.controls.chat('Follow me'); await entered.promise;
  await f.deck.controls.chat('Build a house');
  await until(()=>f.events.some(e=>e.kind==='user.request'));
  held.resolve(reply('Follow me'));
  assert.equal((await old).superseded,true);
  await new Promise(setImmediate);
  const inputs=f.events.filter(e=>['user.request','user.steer'].includes(e.kind));
  assert.equal(inputs.length,1); assert.match(inputs[0].payload.intent,/Build a house/);
  await f.deck.controls.chat('Make the ceilings taller');
  // This fake guest emits no completion receipts for either admitted request.
  assert.deepEqual(f.errors.map(e => e.terminal?.reason), ['no_progress', 'no_progress']);
});
test('ordinary chat does not discard a pending Build handoff', async t => {
  const held=deferred(), entered=deferred();
  const f=await fixture(t,async m=>{
    const text=JSON.parse(m.payload.prompt).request.intent;
    if(text==='Build a house') { entered.resolve(); return held.promise; }
    return chatReply();
  });
  const build=f.deck.controls.chat('Build a house'); await entered.promise;
  await f.deck.controls.chat('Hello'); held.resolve(reply('Build a house'));
  assert.notEqual((await build).superseded,true);
  await until(()=>f.events.some(e=>e.kind==='user.request'));
  assert.match(f.events.find(e=>e.kind==='user.request').payload.intent,/Build a house/);
});
