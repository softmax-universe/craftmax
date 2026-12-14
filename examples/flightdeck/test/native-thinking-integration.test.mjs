// Injected model/guest, real Deck/Sidecar lifecycle; not physical or live-model proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeDeck} from '../native-deck.mjs';
import {Sidecar} from '../sidecar.mjs';
import {until} from '../../../connector/test/endpoint.mjs';

for(const mode of ['complete','cancel','error'])test(`Deck thinking spans Fast and Slow, clears on ${mode}`,async t=>{
  const directory=mkdtempSync(join(tmpdir(),'thinking-'));
  const sidecar=new Sidecar();sidecar.pinThread('thinking');
  const connector=new EventEmitter(),moods=[];
  connector.routes=new Map([['h_pip',{server:'paper',generation:1}]]);
  connector.act=async()=>({source:'adapter',result:{status:'done',code:'stopped'}});
  const fast=Promise.withResolvers(),slow=Promise.withResolvers();let entered=false;
  const deck=await nativeDeck({env:{LLM_MODEL:'test'},directory,connector,sidecar,body:'h_pip',owner:'p_owner',
    createHud:()=>({thinking:active=>moods.push(active),syncHud(){},admitTurn(){},close(){},invalidate(){}}),
    modelPort:{async dispatch(){assert.equal(moods.at(-1),true);await fast.promise;
      return {kind:'llm.reply',payload:{reply:{face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'Build',context_hint:''}}}};}},
    createHost:()=>({boot:async()=>{},close(){slow.resolve();},trace:()=>[],async event(_guest,event){
      if(event.kind==='user.request'){entered=true;await slow.promise;if(mode==='error')throw Error('guest failed');}
    }})});
  t.after(async()=>{fast.resolve();slow.resolve();await deck.close();sidecar.close();rmSync(directory,{recursive:true,force:true});});
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{name:'Pip',owner:{player:'p_owner',online:true}}}}});
  const chat=deck.controls.chat('Build a house');await until(()=>moods.includes(true));
  deck.refresh();assert.equal(sidecar.view.presence.mood,'thinking');
  fast.resolve();await chat;await until(()=>entered);
  deck.refresh();assert.equal(sidecar.view.presence.mood,'thinking');assert.equal(moods.at(-1),true);
  if(mode==='cancel'){const stop=deck.controls.cancel();slow.resolve();await stop;}
  else slow.resolve();
  await until(()=>moods.at(-1)===false);
  deck.refresh();assert.notEqual(sidecar.view.presence.mood,'thinking');
});
