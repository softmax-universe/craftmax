// Disposable reference Paper proof. No provider/model: fixed authored replies
// pass through the existing model port's scripted fake. Never run on the server operator servers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until} from '../../driver/conformance/fixture.mjs';
import {setBlock,blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMemory,step,heard,lines} from '../../minds/replies/index.js';
import {createModelPort,scriptedBackend} from '../../minds/model-port/index.js';
import {OwnerReplyGate,OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

test('T-EVAL-replies Paper: confirmed counts, owner-visible replies and job survives an injected moderation drop',
  {skip:process.env.CRAFTMAX_REPLY_PAPER!=='1',timeout:90000},async t=>{
  const f=await fixture(t),from={x:4,y:78,z:0},to={x:4,y:78,z:2};
  await setBlock(f,from,'minecraft:dirt');await setBlock(f,to,'minecraft:air');
  await f.r.run('helper class Owner minor');
  const observed=[];f.o.bot.on('messagestr',s=>observed.push(s));
  const context={claim:{min:{x:-24,y:77,z:-24},max:{x:24,y:89,z:24}},
    named_places:{source:from,target:to},capabilities:['move-block'],allowed_blocks:['minecraft:dirt']};
  const policy={helper_name:f.data.name,data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars};
  let memory=initialMemory(f.body,f.data.owner.player,context,policy),serial=0;
  const ledger=mkdtempSync(join(tmpdir(),'reply-paper-'));
  t.after(()=>rmSync(ledger,{recursive:true,force:true}));
  const gate=new OwnerReplyGate(ledger,f.data.owner.player);
  const dispatch=async a=>{
    const out=await gate.send(a,body=>({owner:f.data.owner.player,available:body===f.body,policy}),async action=>{
      const r=await f.c.act(action.kind,action.body,action.payload,{id:action.correlation_id});
      assert.ok(r.result);
      return {kind:'mc.result',body:action.body,correlation_id:action.correlation_id,payload:r.result};
    },{purpose:'template'});
    assert.equal(out.sent,true,JSON.stringify(out));
    return {result:out.receipt.payload};
  };
  const advance=e=>{const out=step({...e,body:f.body},memory);memory=out.memory;return out.actions;};
  const port=createModelPort({backend:scriptedBackend(async()=>({type:'job',kind:'move-block',params:{
    from:{name:'source'},to:{name:'target'},block:'minecraft:dirt',count:1}}))});
  const instruction=async line=>{
    f.o.bot.chat(`Pip, ${line}`);
    const message=await f.c.next(m=>m.method==='mc.heard'&&m.params.body===f.body);
    return advance(heard(message,`paper:${++serial}`));
  };
  let sent=0,rewrites=0,drops=0,followups=0;
  const send=async a=>{
    const response=a.kind==='mc.reply'?await dispatch(a):await f.c.act(a.kind,f.body,a.payload,{id:a.correlation_id});assert.ok(response.result);
    if(a.kind==='mc.reply') {
      sent++;if(response.result.code==='moderation_dropped')drops++;
      else {
        assert.equal(response.result.code,'shown');
        if(response.result.evidence.moderation==='rewritten')rewrites++;
        await until(()=>observed.some(s=>s.includes(response.result.evidence.shown)));
      }
    }
    return advance({kind:'mc.result',correlation_id:a.correlation_id,payload:response.result});
  };
  let actions=await instruction('Move dirt from source to target.');
  const request=actions.find(a=>a.kind==='llm.complete');assert.ok(request);
  actions=advance({...await port.dispatch(request),body:f.body});
  let physical=actions.find(a=>a.kind==='mc.goto');assert.ok(physical);
  const ack=actions.find(a=>a.kind==='mc.reply');assert.ok(ack);
  // Explicitly injected correlated drop while work is in flight. No claim that
  // the reference moderator dropped safe prose. The follow-up uses the real wire.
  const follow=advance({kind:'mc.result',correlation_id:ack.correlation_id,payload:{status:'rejected',code:'moderation_dropped'}});
  followups+=follow.length;assert.equal(follow.length,1);assert.notEqual(follow[0].payload.text,ack.payload.text);
  await send(follow[0]);assert.equal(advance({kind:'mc.result',correlation_id:ack.correlation_id,payload:{code:'moderation_dropped'}}).length,0);
  let progressChecks=0;
  while(physical) {
    const result=await f.c.act(physical.kind,f.body,physical.payload,{id:physical.correlation_id});
    assert.equal(result.result.status,'done',JSON.stringify(result.result));
    if(physical.kind==='mc.dig'){await blockViews(f,from,'minecraft:air');await handViews(f,{item:'minecraft:dirt',count:1});}
    if(physical.kind==='mc.place'){await blockViews(f,to,'minecraft:dirt');await handViews(f,null);}
    // Ask after the world mutation but BEFORE releasing its receipt to the mind.
    const status=await instruction("How's it going?");assert.equal(status.length,1);
    assert.equal(status[0].kind,'mc.reply',JSON.stringify(status[0]));
    const text=status[0].payload.text,count=Number(text.match(/Blocks placed: (\d)/)[1]);
    const placed=/Test passed/.test(await f.r.run(`execute if block ${to.x} ${to.y} ${to.z} minecraft:dirt`))?1:0;
    assert.ok(Math.abs(count-placed)<=1);await send(status[0]);progressChecks++;
    const next=advance({kind:'mc.result',correlation_id:physical.correlation_id,payload:result.result});
    for(const a of next.filter(a=>a.kind==='mc.reply'))await send(a);
    physical=next.find(a=>['mc.goto','mc.dig','mc.place'].includes(a.kind));
  }
  assert.equal(memory.grounding.core.job.status,'done',JSON.stringify(memory.grounding.core.job.failure));await blockViews(f,to,'minecraft:dirt');
  // Every generated positive template reaches the real reference moderator unchanged.
  for(const text of Object.values(lines)) {
    const r=await dispatch({kind:'mc.reply',body:f.body,correlation_id:`corpus-${++serial}`,payload:{text}});sent++;
    if(r.result.code==='moderation_dropped')drops++;
    if(r.result.evidence?.moderation==='rewritten')rewrites++;
    assert.equal(r.result.code,'shown');assert.equal(r.result.evidence.shown,text);
  }
  assert.equal(rewrites,0);assert.equal(drops,0);assert.equal(progressChecks,4);assert.equal(followups,1);
  assert.deepEqual(f.c.violations,[]);
  console.log('T-EVAL-replies Paper',JSON.stringify({progressChecks,sent,rewrites,drops,moderationFollowups:followups,jobCompleted:true}));
});

// Narrow surface integration only, NOT the full story-set rate criterion.
test('T-EVAL-replies Paper surfaces: atomic menu and click-bound villager through durable gate, both classes',
  {skip:process.env.CRAFTMAX_REPLY_PAPER!=='1',timeout:90000},async t=>{
  // after hooks run in registration order: remove the owned villager while
  // RCON and the observing owner are still live, before fixture() closes them.
  let f,entity;
  t.after(async()=>{
    if(!f) return;
    assert.match(await f.r.run('cmvillager clear'),/villager: cleared/);
    if(entity) {
      assert.match(await f.r.run(`execute unless entity ${entity.uuid}`),/Test passed/);
      await until(()=>!f.o.entityByUuid(entity.uuid));
    }
    await f.r.run('helper class Owner minor');
  });
  // Admit directly: no pacing await after the gate's current-context check.
  f=await fixture(t,{pace:false});
  const ledger=mkdtempSync(join(tmpdir(),'text-paper-'));
  t.after(()=>rmSync(ledger,{recursive:true,force:true}));
  const gate=new OwnerTextGate(ledger,f.data.owner.player),observed=[];
  f.o.bot.on('messagestr',line=>observed.push(line));
  await f.r.run('cmvillager clear');
  const spawn=await f.r.run('cmvillager spawn Dot 2 78 2');
  const v=spawn.match(/h_[0-9a-f-]+/)?.[0];assert.ok(v,spawn);
  entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Dot'));
  let serial=0,click=null,policy;
  const ctx=body=>({owner:f.data.owner.player,available:body===f.body||body===v,policy,
    villager:v,click:click?.click});
  const send=async a=>gate.send(a,ctx,async wire=>{
    const r=await f.c.act(wire.kind,wire.body,wire.payload,{id:wire.correlation_id});
    assert.ok(r.result);return {kind:'mc.result',body:wire.body,correlation_id:wire.correlation_id,payload:r.result};
  });
  const report=[];
  for(const data_class of ['minor','adult']) {
    await f.r.run(`helper class Owner ${data_class}`);
    policy={data_class,owner_online:true,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars};
    const menu={kind:'menu.open',body:f.body,correlation_id:`surface-menu-${++serial}`,
      payload:{title:'Helper jobs',items:[{slot:0,icon:'minecraft:chest',label:'Choose haul',job:'haul',params:{count:3}}]}};
    const opened=await send(menu);assert.equal(opened.sent,true);assert.equal(opened.receipt.payload.code,'menu_opened');
    const window=await until(()=>f.o.bot.currentWindow?.slots[0]&&f.o.bot.currentWindow);
    const label=window.slots[0].customName;
    assert.equal(typeof label==='string'?label:label.value,'Choose haul');
    assert.match(JSON.stringify(window.title),/Helper jobs/);
    const bad=structuredClone(menu);bad.correlation_id=`surface-denied-${++serial}`;bad.payload.items[0].label='https://evil.invalid';
    assert.equal((await send(bad)).sent,false);assert.equal(f.o.bot.currentWindow.id,window.id);
    f.o.bot.closeWindow(window);await until(()=>!f.o.bot.currentWindow);
    await f.o.bot.activateEntity(f.o.entityByUuid(entity.uuid));
    const heard=await f.c.next(m=>m.method==='villager.clicked');click=heard.params.data;
    assert.equal(click.data_class,data_class);assert.equal(click.player,f.data.owner.player);
    // Fresh authenticated click carries the current class; never trust an action field.
    policy={...policy,data_class:click.data_class};
    const before=observed.filter(s=>s==='[AI] Dot: Welcome to the village.').length;
    const said=await send({kind:'villager.say',body:v,correlation_id:`surface-villager-${++serial}`,
      payload:{villager:v,player:click.player,click:click.click,text:'https://evil.invalid'}});
    assert.equal(said.sent,true);assert.equal(said.decision,'replace');
    assert.deepEqual(said.receipt.payload.evidence,{shown:'Welcome to the village.',moderation:'passed'});
    await until(()=>observed.filter(s=>s==='[AI] Dot: Welcome to the village.').length===before+1);
    click=null;
    assert.match(await f.r.run(`data get entity ${entity.uuid} NoAI`),/1b/);
    report.push({data_class,menuActions:1,menuFields:2,withheldMenus:1,villagerActions:1,drops:0,rewrites:0});
  }
  assert.deepEqual(f.c.violations,[]);
  console.log('T-EVAL-replies Paper surfaces',JSON.stringify(report));
});

test('T-EVAL-replies Paper adult blocklist: free prose and custom menu survive; server moderator still rejects',
  {skip:process.env.CRAFTMAX_REPLY_PAPER!=='1',timeout:90000},async t=>{
  let f;
  t.after(async()=>{if(f){await f.r.run('cmvillager clear');await f.r.run('helper class Owner minor');}});
  f=await fixture(t,{pace:false});
  await f.r.run('helper class Owner adult');
  const root=mkdtempSync(join(tmpdir(),'adult-text-paper-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const gate=new OwnerTextGate(root,f.data.owner.player),observed=[];
  f.o.bot.on('messagestr',line=>observed.push(line));
  const policy={data_class:'adult',mode:'blocklist-moderation',owner_online:true,reply_allowed:true,
    reply_chars:f.c.hello.limits.reply_chars};
  let click=null,v=null,serial=0;
  const context=body=>({owner:f.data.owner.player,available:body===f.body||body===v,policy,villager:v,click});
  const send=(kind,body,payload)=>gate.send({kind,body,payload,correlation_id:`adult-policy-${++serial}`},context,async a=>{
    const r=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
    return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:r.result};
  });
  const prose='Use oak planks for the floor and leave space for a doorway.';
  const said=await send('mc.reply',f.body,{text:prose});
  assert.deepEqual(said.receipt.payload.evidence,{shown:prose,moderation:'passed'});
  await until(()=>observed.some(line=>line.includes(prose)));
  const opened=await send('menu.open',f.body,{title:'Your next projects',items:[
    {slot:0,icon:'minecraft:chest',label:'Rest beside the oak tree',job:'wait',params:{}}]});
  assert.equal(opened.receipt.payload.code,'menu_opened');
  const window=await until(()=>f.o.bot.currentWindow?.slots[0]&&f.o.bot.currentWindow);
  assert.match(JSON.stringify(window.title),/Your next projects/);
  const label=window.slots[0].customName;
  assert.equal(typeof label==='string'?label:label.value,'Rest beside the oak tree');
  f.o.bot.closeWindow(window);await until(()=>!f.o.bot.currentWindow);
  await f.r.run('cmvillager clear');
  v=(await f.r.run('cmvillager spawn Dot 2 78 2')).match(/h_[0-9a-f-]+/)?.[0];assert.ok(v);
  const entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Dot'));
  await f.o.bot.activateEntity(f.o.entityByUuid(entity.uuid));
  click=(await f.c.next(m=>m.method==='villager.clicked')).params.data.click;
  const village='The oak path leads to the village square.';
  const villager=await send('villager.say',v,{villager:v,player:f.data.owner.player,click,text:village});
  assert.deepEqual(villager.receipt.payload.evidence,{shown:village,moderation:'passed'});
  await until(()=>observed.includes(`[AI] Dot: ${village}`));
  // This reference-only word is intentionally NOT in the host blocklist. An
  // actual adapter refusal proves mode selection cannot waive final moderation.
  const dropped=await send('mc.reply',f.body,{text:'badword'});
  assert.equal(dropped.sent,true);assert.equal(dropped.receipt.payload.code,'moderation_dropped');
  assert.equal((await send('mc.reply',f.body,{text:'bad\u0000word'})).sent,false);
  assert.equal(observed.some(line=>line.includes('badword')),false);
  assert.deepEqual(f.c.violations,[]);
});

// Real product AgentSession, not a fixture-supplied textSafety callback. The
// authored model port cannot select provenance; only the private pack producer
// binds the actual clicked player's class/click/quest projection at admission.
test('T-EVAL-replies Paper product pack: current hint, role and cache variants survive unchanged',
  {skip:process.env.CRAFTMAX_REPLY_PAPER!=='1',timeout:90000},async t=>{
  let f;
  t.after(async()=>{if(f){await f.r.run('cmvillager clear');await f.r.run('helper class Owner minor');}});
  f=await fixture(t);
  const home=mkdtempSync(join(tmpdir(),'product-pack-paper-'));t.after(()=>rmSync(home,{recursive:true,force:true}));
  await f.r.run('cmvillager clear');
  const spawnReply=await f.r.run('cmvillager spawn Dot 2 78 2'),body=spawnReply.match(/h_[0-9a-f-]+/)?.[0];assert.ok(body,spawnReply);
  const entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Dot'));
  const observed=[];f.o.bot.on('messagestr',line=>observed.push(line));
  f.c.close();
  for(const data_class of ['minor','adult']) {
    await f.r.run(`helper class Owner ${data_class}`);
    await f.r.run('cmvillager quest Owner {"state":"state.basket.carried"}');
    const child=spawn(process.execPath,['--input-type=module','-e',`
      import {AgentSession} from './driver/src/agent-session.mjs';
      const s=await new AgentSession().connect();let calls=0;
      try {
        const h=await s.createVillagerHost({bindings:{[process.env.PRODUCT_VILLAGER_BODY]:'villager.mira'},
          questState:q=>q?.state??null,port:{async dispatch(a){calls++;const p=JSON.parse(a.payload.prompt);
            return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{villager_id:p.villager,lines:p.approved}}};}}});
        let cursor=s.cursor;
        for(let i=0;i<2;i++) {
          console.log(JSON.stringify({ready:i}));
          const e=await s.events({cursor,op:'villager.clicked',wait_s:10});cursor=e.cursor;
          if(!e.events.length)throw Error('no authenticated click');
          const results=await h.flush();
          console.log(JSON.stringify({results,calls}));
        }
      } finally{s.close();}
    `],{env:{...process.env,HOME:home,PRODUCT_VILLAGER_BODY:body},stdio:['ignore','pipe','pipe']});
    t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL');});
    let output='',errors='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>errors+=b);
    const exited=once(child,'exit');
    for(let i=0;i<2;i++) {
      await until(()=>output.includes(`"ready":${i}`));
      const expected='[AI] Dot: Rain Garden is north of Lantern Square.'+(i===0?' I am the baker.':'');
      const before=observed.filter(line=>line===expected).length;
      await f.o.bot.activateEntity(f.o.entityByUuid(entity.uuid));
      await until(()=>observed.filter(line=>line===expected).length===before+1);
    }
    const [code]=await exited;assert.equal(code,0,errors);
    const reports=output.split('\n').filter(line=>line.includes('"results"')).map(JSON.parse);
    assert.equal(reports.length,2);assert.equal(reports[1].calls,1);
    assert.deepEqual(reports[1].results,[{disposition:'receipt',status:'done',code:'shown'},{disposition:'receipt',status:'done',code:'shown'}]);
    console.log('T-EVAL product pack',JSON.stringify({data_class,villagerActions:2,cacheModelCalls:1,primaryHints:2,optionalRoleLines:1,drops:0,rewrites:0}));
  }
});
