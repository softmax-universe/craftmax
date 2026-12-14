// Real Deck selection rollback with injected model and guest execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeDeck} from '../native-deck.mjs';
import {Sidecar} from '../sidecar.mjs';
import {until} from '../../../connector/test/endpoint.mjs';

test('revoked helper switch restores the previous active thinking HUD',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'thinking-switch-'));
  const sidecar=new Sidecar();sidecar.pinThread('switch');
  const connector=new EventEmitter(),moods=[];
  connector.routes=new Map(['h_pip','h_dot'].map(body=>[body,{server:'paper',generation:1}]));
  connector.act=async()=>({source:'adapter',result:{status:'done',code:'stopped'}});
  const slow=Promise.withResolvers(),closing=Promise.withResolvers(),release=Promise.withResolvers();
  let entered=false,holdClose=false,admitted=true;
  const deck=await nativeDeck({env:{LLM_MODEL:'test'},directory,connector,sidecar,body:'h_pip',owner:'p_owner',
    createHud:body=>({thinking:active=>moods.push([body,active]),syncHud(){},admitTurn(){},invalidate(){},async close(){if(holdClose){closing.resolve();await release.promise;}}}),
    modelPort:{async dispatch(){return {kind:'llm.reply',payload:{reply:{face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'Build',context_hint:''}}}};}},
    createHost:()=>({boot:async()=>{},close(){slow.resolve();},trace:()=>[],async event(_guest,event){if(event.kind==='user.request'){entered=true;await slow.promise;}}})});
  t.after(async()=>{holdClose=false;release.resolve();slow.resolve();await deck.close();sidecar.close();rmSync(directory,{recursive:true,force:true});});
  for(const body of ['h_pip','h_dot'])connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body,data:{name:body,owner:{player:'p_owner',online:true}}}}});
  await deck.controls.chat('Build a house');await until(()=>entered);
  holdClose=true;
  const switching=deck.controls.selectHelper('h_dot',()=>admitted);
  await closing.promise;admitted=false;release.resolve();
  await assert.rejects(switching,/unavailable while switching/);
  deck.refresh();
  assert.deepEqual(moods.at(-1),['h_pip',true]);
  assert.equal(sidecar.view.presence.mood,'thinking');
});
