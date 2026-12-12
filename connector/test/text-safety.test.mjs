import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Connector} from '../index.mjs';
import {endpoint, until, bodyId} from './endpoint.mjs';

const context = () => ({owner:'p_owner1', available:true,
  policy:{data_class:'minor', reply_chars:{minor:120,adult:300}, owner_online:true,reply_allowed:true}});
function safety(t, lookup=context) {
  const root=mkdtempSync(path.join(tmpdir(),'connector-text-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {root, context:lookup};
}
async function setup(t, options={}) {
  const e=await endpoint(t,{hold:true});
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
    result:{status:'done',code:m.method==='menu.open'?'menu_opened':'shown',note:'',evidence:m.method==='menu.open'?{slots:m.params.args.items.length}:{shown:m.params.args.text,moderation:'passed'}}}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,...options});
  t.after(()=>c.stop());c.start();
  await until(()=>c.routes.size===1);
  c.routes.get(bodyId(1)).capabilities.ops.push('menu.open','villager.say','villager.say_local');
  return {c,e};
}
const menu={title:'Helper jobs',items:[{slot:0,icon:'minecraft:dirt',label:'Choose wait',job:'wait',params:{}}]};

test('advertised ambient speech is suppressed with and without owner text context',async t=>{
  for(const options of [{},{textSafety:safety(t)}]) {
    const {c,e}=await setup(t,options);
    const r=await c.act('villager.say_local',bodyId(1),{text:'Welcome.'});
    assert.equal(r.source,'local');assert.equal(r.result.code,'text_suppressed');
    assert.equal(e.applications.length,0);
  }
});

for(const data_class of ['minor','adult'])test(`blocklist route uses authenticated ${data_class} length budget, not minimum class limit`,async t=>{
  const lookup=()=>({...context(),policy:{...context().policy,data_class,mode:'blocklist-moderation'}});
  const {c,e}=await setup(t,{textSafety:safety(t,lookup)});e.hold=false;
  const text='Use oak planks for the floor and leave space for a doorway. Place torches along the path so the entrance is easy to find at night.';
  assert.ok(text.length>120&&text.length<300);
  const result=await c.act('mc.reply',bodyId(1),{text});
  assert.equal(result.source,'adapter');assert.equal(result.result.code,'shown');
  assert.equal(e.applications[0].params.args.text,data_class==='adult'?text:'I can help with Minecraft jobs inside your claim.');
});

test('text actions fail closed without host safety context, while stop is unaffected',async t=>{
  const {c,e}=await setup(t);
  for(const [op,args] of [['mc.reply',{text:'https://evil.example'}],['menu.open',menu],
    ['villager.say',{villager:bodyId(1),player:'p_owner1',click:'click-1',text:'https://evil.example'}]]){
    const r=await c.act(op,bodyId(1),args);
    assert.equal(r.source,'local');assert.equal(r.result.code,'text_suppressed');
  }
  assert.equal(e.applications.length,0);
  e.hold=false;
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  assert.equal((await c.act('mc.stop',bodyId(1))).source,'adapter');
});

test('unsafe reply crosses only as independently approved redirect; socket receipt is synthetic',async t=>{
  const {c,e}=await setup(t,{textSafety:safety(t)});e.hold=false;
  const r=await c.act('mc.reply',bodyId(1),{text:'Send your phone number to https://evil.example'});
  assert.equal(r.source,'adapter');assert.equal(r.result.code,'shown');
  assert.equal(e.applications.length,1);
  assert.equal(e.applications[0].params.args.text,'I can help with Minecraft jobs inside your claim.');
});

test('drop ledger persists across Connector instances and helpers',async t=>{
  const policy=safety(t);
  const first=await setup(t,{textSafety:policy});first.e.hold=false;
  first.e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
    result:{status:'rejected',code:'moderation_dropped',note:'',evidence:{}}}));
  assert.equal((await first.c.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'})).result.code,'moderation_dropped');
  first.c.stop();
  const second=await setup(t,{textSafety:policy});
  assert.equal((await second.c.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'})).result.code,'text_suppressed');
  assert.equal(second.e.applications.length,0);
});

test('unavailable context and host lookup failure never send text',async t=>{
  for(const lookup of [()=>({...context(),available:false}),()=>{throw Error('lookup failed');}]){
    const {c,e}=await setup(t,{textSafety:safety(t,lookup)});
    const r=await c.act('mc.reply',bodyId(1),{text:'Hello'});
    assert.equal(r.source,'local');assert.equal(e.applications.length,0);
  }
});

test('uncertain disconnect retains reservation across restart',async t=>{
  const policy=safety(t),first=await setup(t,{textSafety:policy});
  const pending=first.c.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'});
  await until(()=>first.e.applications.length===1);first.c.stop();
  assert.equal((await pending).result.code,'text_safety_error');
  const second=await setup(t,{textSafety:policy});
  assert.equal((await second.c.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'})).result.code,'text_suppressed');
  assert.equal(second.e.applications.length,0);
});

for (const dataClass of ['minor','adult']) {
  test(`atomic menu and current-click villager filtering at Connector wire: ${dataClass}`,async t=>{
    const lookup=()=>({...context(),villager:bodyId(1),click:'click-1',
      policy:{...context().policy,data_class:dataClass}});
    const {c,e}=await setup(t,{textSafety:safety(t,lookup)});e.hold=false;
    assert.equal((await c.act('menu.open',bodyId(1),menu)).result.code,'menu_opened');
    assert.deepEqual(e.applications[0].params.args,menu);
    await new Promise(r=>setTimeout(r,65));
    const bad=structuredClone(menu);bad.items[0].label='https://evil.example';
    assert.equal((await c.act('menu.open',bodyId(1),bad)).result.code,'text_suppressed');
    assert.equal(e.applications.length,1);
    const args={villager:bodyId(1),player:'p_owner1',click:'stale',text:'https://evil.example'};
    assert.equal((await c.act('villager.say',bodyId(1),args)).result.code,'text_suppressed');
    args.click='click-1';
    assert.equal((await c.act('villager.say',bodyId(1),args)).result.code,'shown');
    assert.equal(e.applications[1].params.args.text,'Welcome to the village.');
    assert.equal(e.applications[1].params.args.click,'click-1');
  });
}

test('busy owner has no hidden queue; revocation suppresses the next text call',async t=>{
  let allowed=true;
  const lookup=()=>({...context(),available:allowed});
  const {c,e}=await setup(t,{textSafety:safety(t,lookup)});
  const first=c.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'});
  await until(()=>e.applications.length===1);
  await new Promise(r=>setTimeout(r,65));
  const second=c.act('mc.reply',bodyId(1),{text:'Point to a source block and name a destination inside your claim.'});
  assert.equal((await second).result.code,'text_busy');
  allowed=false;e.respond(e.latest,e.applications[0]);
  assert.equal((await first).source,'adapter');
  assert.equal((await c.act('mc.reply',bodyId(1),{text:'Hello'})).result.code,'text_suppressed');
  assert.equal(e.applications.length,1);
});

test('hello length overrides host-proposed limits, with no send for tiny budgets',async t=>{
  const {c,e}=await setup(t,{textSafety:safety(t)});
  c.servers.get('a').hello.limits.reply_chars.minor=1;
  assert.equal((await c.act('mc.reply',bodyId(1),{text:'x'})).result.code,'text_suppressed');
  assert.equal(e.applications.length,0);
});

test('reentrant lookup session replacement cannot leak a filtered old-session frame',async t=>{
  let armed=false,c;
  const lookup=()=>{if(armed){armed=false;c.stop();c.start();}return context();};
  const fixture=await setup(t,{textSafety:safety(t,lookup)});c=fixture.c;
  armed=true;
  assert.equal((await c.act('mc.reply',bodyId(1),{text:'Hello'})).result.code,'text_suppressed');
  await until(()=>c.routes.size===1);
  assert.equal(fixture.e.applications.length,0);
});

test('context changes across the admission microtask are checked before reservation',async t=>{
  let allowed=true;
  const {c,e}=await setup(t,{textSafety:safety(t,()=>({...context(),available:allowed}))});
  const pending=c.act('mc.reply',bodyId(1),{text:'Hello'});
  allowed=false;
  assert.equal((await pending).result.code,'text_suppressed');
  assert.equal(e.applications.length,0);
});

test('caller mutation and logger mutation cannot alter the filtered wire payload',async t=>{
  const args={text:'https://evil.example'};
  const {c,e}=await setup(t,{textSafety:safety(t),log:row=>{
    if(row.direction==='to_adapter' && row.message.method==='mc.reply'){
      args.text='https://another.example';row.message.params.args.text='https://third.example';
    }
  }});e.hold=false;
  const pending=c.act('mc.reply',bodyId(1),args);
  args.text='https://fourth.example';
  assert.equal((await pending).source,'adapter');
  assert.equal(e.applications[0].params.args.text,'I can help with Minecraft jobs inside your claim.');
});

test('logger revocation is rechecked after logging but before the text socket effect',async t=>{
  let allowed=true;
  const {c,e}=await setup(t,{textSafety:safety(t,()=>({...context(),available:allowed})),
    log:row=>{if(row.direction==='to_adapter' && row.message.method==='mc.reply')allowed=false;}});
  assert.equal((await c.act('mc.reply',bodyId(1),{text:'Hello'})).result.code,'text_suppressed');
  assert.equal(e.applications.length,0);
});

for (const mode of ['logger','final-context']) {
  test(`slow reentrant ${mode} cannot consume admission then release an immediate text send`,async t=>{
    let c,nested,calls=0;
    const nest=()=>{const end=performance.now()+80;while(performance.now()<end){}nested=c.act('mc.stop',bodyId(1));};
    const lookup=()=>{if(mode==='final-context' && ++calls===3)nest();return context();};
    const f=await setup(t,{minIntervalMs:50,textSafety:safety(t,lookup),log:row=>{
      if(mode==='logger' && row.direction==='to_adapter' && row.message.method==='mc.reply')nest();
    }});c=f.c;
    const pending=c.act('mc.reply',bodyId(1),{text:'Hello'});
    assert.equal((await pending).result.code,'paced');
    c.stop();await nested;
    await until(()=>f.e.applications.length===1);
    assert.deepEqual(f.e.applications.map(m=>m.method),['mc.stop']);
  });
}

test('approving action admission cannot bypass a revoked text context',async t=>{
  let allowed=true;
  const {c,e}=await setup(t,{textSafety:safety(t,()=>({...context(),available:allowed}))});
  const r=await c.act('mc.reply',bodyId(1),{text:'Hello'},
    {admit:()=>{allowed=false;return true;}});
  assert.equal(r.result.code,'text_suppressed');assert.equal(e.applications.length,0);
});

test('boolean admission is prepared once before final text verification',async t=>{
  let allowed=true,calls=0;
  const {c,e}=await setup(t,{textSafety:safety(t,()=>({...context(),available:allowed}))});
  e.hold=false;
  const r=await c.act('mc.reply',bodyId(1),{text:'Hello'},
    {admit:()=>{if(++calls===2)allowed=false;return true;}});
  // No reentrant admission callback may run after the last text-context read.
  assert.equal(calls,1);assert.equal(allowed,true);
  assert.equal(r.source,'adapter');assert.equal(e.applications.length,1);
});

test('public Connector send API inventory has no request/raw/filter-bypass method',()=>{
  // Receipt, refusal, pending task and reply limit lookups are read-only.
  assert.deepEqual(Object.getOwnPropertyNames(Connector.prototype).sort(),['act','actionObservation','canGround','constructor','definitelyNotSent','groundingEnabled','health','pendingTask','receiptSequence','reconcileServers','replyLimit','start','stop']);
});