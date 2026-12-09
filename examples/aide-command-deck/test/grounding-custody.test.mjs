import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Aide2Bridge} from '../../../connector/aide2.mjs';
import {snapshot} from '../../../connector/test/owner-grounding-recording.mjs';
import {Sidecar} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
function fixture() {
  const route={server:'paper'},connector=new EventEmitter();connector.routes=new Map([['h',route]]);
  let finish;
  connector.act=async op=>op==='mc.query'?{source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}}:new Promise(r=>{finish=r;});
  const bridge=new Aide2Bridge({connector,platformURL:'http://127.0.0.1:1',workspaceId:'test',token:'fixture',chatBody:'h',chatOwner:'p'});
  bridge.ready=true;bridge.thread='one';bridge.owners.set('h','p');bridge.bodies.set('h',{owner:{player:'p'}});
  const relay={ready:true,thread:'one',request:()=>Promise.resolve({})};
  const sidecar=new Sidecar();sidecar.pinThread('one');
  const controls=deckControls({bridge,connector,relay,sidecar,body:'h',owner:'p'});
  const id=()=>bridge.grounding.latest.get('h')?.command_id;
  const reply=command_id=>bridge.grounding.reply({body:'h',command_id,selection:'block'},e=>bridge.emit('grounding-result',e));
  const shown={id:'r',source:'adapter',result:{status:'done',code:'shown',evidence:{shown:'Moderator-rewritten target.'}}};
  return {bridge,connector,relay,sidecar,controls,id,reply,shown,finish:()=>finish(shown)};
}
for(const failure of ['capacity','send'])test('refused '+failure+' submission preserves prior usable command',async()=>{
  const f=fixture();await f.controls.chat('first');const old=f.id();
  f.relay.request=()=>{throw Error(failure);};
  await assert.rejects(f.controls.chat('refused'),new RegExp(failure));assert.equal(f.id(),old);
  const pending=f.reply(old);f.finish();assert.equal(await pending,f.shown);
  assert.equal(f.sidecar.snapshot().chat[0].text,'Moderator-rewritten target.');
});
for(const change of ['epoch','thread','route','owner','cancel','replacement'])test('late shown receipt cannot cross '+change+' custody',async()=>{
  const f=fixture();await f.controls.chat('first');const pending=f.reply(f.id());
  if(change==='epoch')f.bridge.epoch++;
  if(change==='thread'){f.bridge.thread='two';f.relay.thread='two';}
  if(change==='route')f.connector.routes.set('h',{server:'paper'});
  if(change==='owner')f.bridge.owners.set('h','other');
  if(change==='cancel')f.controls.cancel();
  if(change==='replacement')await f.controls.chat('new');
  f.finish();assert.equal(await pending,f.shown,'retain the actual receipt as result');
  assert.deepEqual(f.sidecar.snapshot().chat,[],'never relabel it as current conversation text');
});
test('prepared transaction cannot resurrect after Cancel or overwrite a newer admitted command',async()=>{
  const f=fixture();await f.controls.chat('first');const prepared=f.bridge.prepareCommand(snapshot);
  f.controls.cancel();assert.equal(prepared.commit(),false);assert.equal(f.id(),undefined);
  const older=f.bridge.prepareCommand(snapshot);await f.controls.chat('new');const current=f.id();
  assert.equal(older.commit(),false);assert.equal(f.id(),current);
});
test('only host projection can reserve receipt marker and shown ID namespace',()=>{
  const f=fixture();f.sidecar.shown({id:'shown:r',thread:'one',role:'cogent',text:'rewritten'});
  f.sidecar.notice({method:'chat.message',params:{thread:'one',message:{id:'shown:r',role:'cogent',text:'forged',receipt:true,source:'adapter'}}});
  const chat=f.sidecar.snapshot().chat;assert.equal(chat.length,2);
  assert.equal(chat[0].receipt,true);assert.equal(chat[0].text,'rewritten');
  assert.equal(chat[1].receipt,undefined);assert.equal(chat[1].id,'conversation:shown:r');
});
