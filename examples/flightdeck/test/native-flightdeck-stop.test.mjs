// Scoped Flightdeck controls preserve native owner/route custody and selection.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

async function setup(t, boot = async()=>{}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-flightdeck-stop-'));
  t.after(() => rmSync(directory, {recursive:true,force:true}));
  const connector = new EventEmitter(), calls = [], errors = [];
  connector.routes = new Map(['h_a','h_b','h_foreign'].map(body => [body,{server:'paper'}]));
  connector.act = async (op,body,args,options) => {
    assert.equal(options.admit()(),true);
    calls.push({op,body});
    return {source:'adapter',result:{status:'done',code:'stopped'}};
  };
  let state;
  const deck = await nativeDeck({env:{LLM_MODEL:'test'},directory,connector,body:'h_a',owner:'p_owner',
    sidecar:{thread:'stop',view:{},emit(type,data){if(type==='state.update')state={...state,...data,status:{...state?.status,...data.status}};},
      projectPresence(){},error(e){errors.push(e);}},
    modelPort:{dispatch:async()=>{throw Error('unexpected inference');}},
    createHost:({stateRoot})=>({boot:()=>boot(stateRoot),close(){},trace:()=>[],event:async()=>{}})});
  t.after(()=>deck.close());
  for(const body of connector.routes.keys()) connector.emit('notification',{server:'paper',message:{
    method:'body.appeared',params:{body,seq:1,data:{name:body==='h_b'?'Dot':'Pip',owner:{player:body==='h_foreign'?'p_foreign':'p_owner',online:true}}}}});
  await new Promise(setImmediate);
  return {deck,calls,errors,connector,state:()=>state};
}

test('native explicit sibling Stop and fleet Stop preserve selection and exclude foreign bodies',async t=>{
  const {deck,calls,errors,state} = await setup(t);
  assert.equal((await deck.controls.cancel({body:'h_b'})).paused,true);
  assert.deepEqual(calls,[{op:'mc.stop',body:'h_b'}]);
  assert.equal(state().status.body,'h_a');
  calls.length=0;
  assert.equal(deck.controls.action('mc.stop',{},'h_b').accepted,true);
  await new Promise(setImmediate);
  assert.deepEqual(calls,[{op:'mc.stop',body:'h_b'}]);
  assert.equal(state().status.body,'h_a');
  calls.length=0;
  const result=await deck.controls.cancel({fleet:true});
  assert.deepEqual(result.results.map(r=>r.body).sort(),['h_a','h_b']);
  assert.deepEqual(calls.map(c=>c.body).sort(),['h_a','h_b']);
  assert.equal(state().status.body,'h_a');
  assert.deepEqual(errors,[]);
});

test('native scoped controls reject foreign, stale and non-Stop explicit targets before dispatch',async t=>{
  const {deck,calls,connector}=await setup(t);
  await assert.rejects(deck.controls.cancel({body:'h_foreign'}),/not live/);
  assert.throws(()=>deck.controls.action('mc.stop',{},'h_foreign'),/not live/);
  assert.throws(()=>deck.controls.action('mc.query',{},'h_b'),/Invalid Stop target/);
  connector.routes.set('h_b',{server:'paper'});
  await assert.rejects(deck.controls.cancel({body:'h_b'}),/not live/);
  assert.throws(()=>deck.controls.action('mc.stop',{},'h_b'),/not live/);
  assert.deepEqual(calls,[]);
});

for (const target of ['h_a','h_b']) test('native scoped Stop fences only its own pending startup: '+target,async t=>{
  let entered, release;
  const starting=new Promise(resolve=>{entered=resolve;});
  const held=new Promise(resolve=>{release=resolve;});
  const {deck,state}=await setup(t,async root=>{
    if(root.endsWith('h_b')) { entered(); await held; }
  });
  const chat=deck.controls.chat('Dot, hello');
  const settled=chat.then(value=>({value}),error=>({error}));
  await starting;
  await deck.controls.cancel({body:target});
  release();
  const result=await settled;
  if(target==='h_b')assert.match(result.error?.message ?? '',/custody changed/);
  else assert.equal(result.value?.accepted,true);
  assert.equal(state().status.body,'h_a');
});
