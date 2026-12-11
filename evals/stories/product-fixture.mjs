// Operator scaffolding is shared, but every helper action uses the SHIPPED
// AgentSession and mandatory product Connector/OwnerTextGate. Never fixture-client.
import assert from 'node:assert/strict';
import {rcon,owner,command,until,sleep} from '../../driver/conformance/fixture.mjs';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {fixtureStep} from './product-fixture-control.mjs';
import {attachPositiveObservation} from './positive-observation.mjs';

export async function productFixture(t,{dataClass='minor',kind='allay',signal}={}) {
  assert.ok(['minor','adult'].includes(dataClass));
  assert.ok(['allay','golem'].includes(kind));
  signal?.throwIfAborted();
  const f={};let session,cursor=0;
  const stop=()=>{session?.close();f.o?.quit();f.r?.close();};
  const wait=(start,dispose,own)=>fixtureStep(signal,start,dispose,own);
  signal?.addEventListener('abort',stop,{once:true});
  t.after(async()=>{
    signal?.removeEventListener('abort',stop);
    try {
      if(!signal?.aborted&&f.r) {await f.r.run('cmvillager clear');await f.r.run('helper class Owner minor');}
      if(!signal?.aborted&&f.o&&!f.o.bot._client.ended){f.o.bot.chat('/helper dismiss');await sleep(250);}
    }finally{session?.close();f.o?.quit();f.r?.close();}
  });
  await wait(()=>rcon(),r=>r.close(),r=>{f.r=r;});await wait(()=>owner(),o=>o.quit(),o=>{f.o=o;});
  await wait(()=>f.r.run('gamemode creative Owner'));await wait(()=>f.r.run('tp Owner 0 78 0'));
  await wait(()=>f.r.run('fill -24 77 -24 24 77 24 stone'));await wait(()=>f.r.run('fill -24 78 -24 24 89 24 air'));
  signal?.throwIfAborted();
  f.o.bot.chat('/helper dismiss');await wait(()=>sleep(300));
  await wait(()=>f.r.run(`helper class Owner ${dataClass}`));
  await wait(()=>command(f.o,'/helper claim','claimed'));
  signal?.throwIfAborted();
  session=new AgentSession();await wait(()=>session.connect());f.session=session;
  f.c={
    get hello(){return session.connector.hello;},get violations(){return session.connector.violations;},
    act:(op,body,args,options={})=>session.request(op,body,args,options.deadline_s??10),
    close:()=>session.close(),whenClosed:()=>session.connector.whenClosed(),
    async next(predicate,{timeoutMs=10000}={}) {
      const end=Date.now()+timeoutMs;
      while(Date.now()<end) {
        const out=await session.events({cursor,wait_s:Math.min(1,(end-Date.now())/1000)});
        assert.equal(out.truncated,false,'product observation history gap');
        for(const e of out.events){cursor=e.cursor;if(predicate(e))return e;}
      }
      throw Error('product observation did not arrive');
    }
  };
  await wait(()=>command(f.o,`/helper spawn Pip${kind==='golem'?' golem':''}`,'spawned'));
  const appeared=await wait(()=>f.c.next(m=>m.method==='body.appeared'));f.body=appeared.params.body;f.data=appeared.params.data;
  assert.equal(f.data.owner.data_class,dataClass);
  f.initialState=(await wait(()=>f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body))).params.data;
  f.e=await wait(()=>until(()=>f.o.entities(kind==='golem'?'iron_golem':'allay').find(e=>f.o.customName(e)===f.data.name)));
  signal?.throwIfAborted();
  attachPositiveObservation(f,t,dataClass);
  return f;
}