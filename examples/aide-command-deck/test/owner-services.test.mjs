import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerSkillControllers} from '../run-v4.mjs';
import {ownerTraceConnector} from '../trace.mjs';
import {buildLandmarkOutcome} from '../../../connector/world-memory-bridge.mjs';
test('settled build memory keeps admission owner after lock switches',()=>{
  const entries=[],memory={owner:'p_owner',register:e=>{entries.push(e);return true;}};
  const bridge={chatBody:'h_dot',chatOwner:'p_owner',refreshBlackboard(){}};
  buildLandmarkOutcome(bridge,memory,{id:'job',body:'h_pip',owner:'p_owner',cells:[],complete:true});
  buildLandmarkOutcome(bridge,memory,{id:'foreign',body:'h_pip',owner:'p_other',cells:[],complete:true});
  assert.deepEqual(entries.map(e=>e.id),['job']);
});

test('owner controllers lazily pin separate helpers and refuse revoked bodies',async()=>{
  const owned=new Set(['pip','dot']),created=[],closed=[];
  const services=ownerSkillControllers({isOwned:b=>owned.has(b),create:body=>{
    created.push(body);return {run:async input=>({body,input}),active:b=>b===body,cancel:b=>assert.equal(b,body),close:()=>closed.push(body)};
  }});
  assert.equal((await services.run({body:'dot'})).body,'dot');
  assert.equal((await services.run({body:'pip'})).body,'pip');
  assert.equal((await services.run({body:'dot'})).body,'dot');
  assert.deepEqual(created,['dot','pip']);
  owned.delete('dot');assert.throws(()=>services.run({body:'dot'}),/not live or owned/);
  assert.equal(services.active('pip'),true);services.cancel('pip');services.close();
  assert.deepEqual(closed,['dot','pip']);assert.equal(services.active('pip'),false);
});

test('bridge reset cancels every instantiated helper skill controller',async()=>{
  const {Aide2Bridge}=await import('../../../connector/aide2.mjs');
  const {Connector}=await import('../../../connector/index.mjs');
  const connector=new Connector({servers:[]});
  const cancelled=[];
  const services=ownerSkillControllers({isOwned:()=>true,create:body=>({
    run:async()=>{},cancel:target=>cancelled.push([body,target]),close(){}
  })});
  await services.run({body:'pip'});await services.run({body:'dot'});
  services.cancel('pip');assert.deepEqual(cancelled,[['pip','pip']]);
  cancelled.length=0;
  const bridge=new Aide2Bridge({connector,platformURL:'ws://127.0.0.1:1',workspaceId:'test',token:'test'});
  bridge.skillController=services;bridge.stop();
  assert.deepEqual(cancelled,[['pip',undefined],['dot',undefined]]);
});

test('owner traces retain sibling and late in-flight attribution without startup body',()=>{
  const owned=new Set(['pip','dot']),events=[];
  const sidecar={limit:10,emit:(kind,value)=>events.push({kind,...value})};
  const observer=ownerTraceConnector(sidecar,b=>owned.has(b));
  const send=(body,id)=>observer.log({direction:'to_adapter',message:{id,method:'mc.goto',params:{body,args:{x:1}}}});
  send('pip','p');send('dot','d');send('foreign','f');owned.delete('pip');
  observer.outcome({id:'p',body:'pip',op:'mc.goto',source:'adapter',result:{status:'done',code:'arrived'}});
  observer.outcome({id:'d',body:'dot',op:'mc.goto',source:'adapter',result:{status:'done',code:'arrived'}});
  assert.deepEqual(events.map(e=>[e.body,e.phase]),[['pip','dispatch-attempt'],['dot','dispatch-attempt'],['pip','result'],['dot','result']]);
  assert.equal(sidecar.transportTrace,true);
});

test('owner traces publish query receipts only for the original owned route', () => {
  const routes = new Map([['pip', {}]]);
  const events = [];
  const observer = ownerTraceConnector({ limit: 10, emit: (kind, value) => events.push(value) }, body => routes.get(body));
  for (const id of ['unchanged', 'transferred', 'replaced']) {
    routes.set('pip', {});
    observer.log({ direction: 'to_adapter', message: { id, method: 'mc.query', params: { body: 'pip', args: { what: 'inventory' } } } });
    if (id === 'transferred') routes.delete('pip');
    if (id === 'replaced') routes.set('pip', {});
    observer.outcome({ id, body: 'pip', op: 'mc.query', source: 'adapter',
      result: { status: 'done', evidence: { inventory: [id] } } });
  }
  assert.deepEqual(events.filter(event => event.phase === 'result').map(event => event.receipt.result.evidence.inventory), [['unchanged']]);
});

test('owner traces scope unpaired local outcomes to the current owned body and route', () => {
  const route = {server: 'paper', generation: 2};
  const routes = new Map([['dot', route]]);
  const events = [];
  const observer = ownerTraceConnector({limit: 10, emit: (kind, value) => events.push(value)}, body => routes.get(body));
  const local = {...route, body: 'dot', op: 'mc.follow', source: 'local', result: {status: 'cancelled', code: 'bad_args'}};
  observer.outcome({...local, id: 'foreign-owner', body: 'foreign'});
  observer.outcome({...local, id: 'foreign-server', server: 'other'});
  observer.outcome({...local, id: 'old-generation', generation: 1});
  observer.outcome({...local, id: 'missing-generation', generation: undefined});
  observer.outcome({...local, id: 'unpaired-adapter', source: 'adapter'});
  observer.outcome({...local, id: 'current'});
  observer.outcome({...local, id: 'current-query', op: 'mc.query'});
  routes.delete('dot');
  observer.outcome({...local, id: 'revoked'});
  assert.deepEqual(events.map(event => [event.id, event.body, event.phase, event.source]), [
    ['current', 'dot', 'result', 'local'],
    ['current-query', 'dot', 'result', 'local'],
  ]);
});
