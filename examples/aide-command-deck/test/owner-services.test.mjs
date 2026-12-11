import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerSkillControllers,ownerTraceConnector} from '../run.mjs';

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
