// Owned reference fixture only: callback custody is NOT production authority.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {fixture,command,owner,until,sleep} from '../../driver/conformance/fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {blockViews,handViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {AwayBuildRuntime} from '../../minds/away/runtime.js';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
import {awayOutput} from '../replay/away.mjs';
import {isDeepStrictEqual} from 'node:util';
const source={x:-6,y:78,z:7},block='minecraft:oak_planks';
export async function runAwayScenario(t,scenario,{dataClass='minor',signal,observeStep}={}) {
  signal?.throwIfAborted();
  assert.equal(process.env.MC_HOST,'127.0.0.1','explicit disposable loopback only');
  assert.ok(process.env.CRAFTMAX_STATE,'owned state required');
  // The launch cap is a bounded TEST profile, never a production policy choice.
  const config=readFileSync(path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/config.yml'),'utf8');
  if(scenario==='cap')assert.match(config,/away-work:\s*\n\s+minutes: 15\s*\n\s+actions: 20\b/);
  assert.ok(['off','on','cap'].includes(scenario));
  assert.ok(['minor','adult'].includes(dataClass));
  const f=await fixture(t,{pace:false});
  await f.r.run(`helper class Owner ${dataClass}`);
  await command(f.o,`/helper away ${scenario==='off'?'off':'on'}`,`away ${scenario==='off'?'off':'on'}`);
  const witness=await joinOwner({host:process.env.MC_HOST,port:Number(process.env.MC_PORT),username:'AwayWitness'});
  t.after(()=>witness.quit());
  await f.r.run('gamemode creative AwayWitness');await f.r.run('tp AwayWitness 0 78 3');
  await until(()=>witness.entityByUuid(f.e.uuid));const view={...f,o:witness};
  await f.r.run(`setblock ${xyz(source)} chest`);
  await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"${block}",count:12}]}`);
  await blockViews(view,source,'minecraft:chest');
  const root=mkdtempSync(path.join(tmpdir(),'away-paper-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const claimRevision='owned-away-fixture-v1',admission={nowMs:200,maxAgeMs:1000,claimRevision};
  let actualOwner={online:true,away_work:scenario==='off'?'off':'on'},returning=false,ready=false;
  let returnAt=null,shownAt=null,fault=null;
  const sent=[],observed=[];
  const rt=new AwayBuildRuntime(path.join(root,'memory'),f.body,{observeStep,authorize:a=>
    !fault && !f.c.closed && a.body===f.body && f.data.capabilities.ops.includes(a.kind)
      && (actualOwner.online || actualOwner.away_work==='on'&&a.kind!=='mc.reply')});
  rt.connect(admission,actualOwner);
  const receive=ev=>{
    const m=JSON.parse(typeof ev.data==='string'?ev.data:Buffer.from(ev.data).toString('utf8'));
    if(m.method!=='mc.state'||m.params.body!==f.body)return;
    const p=m.params.data;actualOwner={online:p.owner.online,away_work:p.owner.away_work};
    if(returning&&actualOwner.online&&returnAt===null)returnAt=performance.now();
    if(returning&&!ready&&actualOwner.online)return; // attach real client collector before summary dispatch
    try{rt.observe(p);}catch(e){fault=e;}
  };
  f.c.ws.addEventListener('message',receive);t.after(()=>f.c.ws.removeEventListener('message',receive));
  const gate=new OwnerTextGate(path.join(root,'text'),f.data.owner.player);
  const physical=async a=>{
    signal?.throwIfAborted();
    assert.equal(rt.authorize(a,rt.snapshot()),true,'last-hop current policy/custody');
    sent.push({kind:a.kind,id:a.correlation_id,online:actualOwner.online});
    const r=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
    assert.ok(r.result,JSON.stringify(r));
    return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:r.result};
  };
  const deliver=async a=>{
    assert.ok(a.kind.startsWith('mc.'),'typed build cannot dispatch model calls');
    if(a.kind!=='mc.reply')return physical(a);
    const out=await gate.send(a,body=>({owner:f.data.owner.player,available:body===f.body,
      policy:{data_class:dataClass,owner_online:actualOwner.online,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars}}),physical,{purpose:'template'});
    assert.equal(out.sent,true,JSON.stringify(out));assert.equal(out.receipt.payload.code,'shown');
    assert.equal(out.receipt.payload.evidence.shown,a.payload.text,'real moderator preserves exact verified-count summary');
    return out.receipt;
  };
  rt.accept({kind:'build.context',body:f.body,payload:{createdAtMs:100,claimRevision}});
  const total=scenario==='on'?2:8;
  rt.accept({kind:'job.start',body:f.body,payload:{id:`away-${scenario}`,kind:'build',params:{source,
    shape:'floor',origin:{x:0,y:78,z:0},size:{width:scenario==='on'?2:4,depth:scenario==='on'?1:2},block}}});
  const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;
  await until(()=>actualOwner.online===false);
  const offlineStart=sent.length;
  await rt.drain(deliver);if(fault)throw fault;
  if(scenario==='off') {
    await sleep(1200);await rt.drain(deliver);
    assert.equal(sent.length,offlineStart,'ZERO sends after observed departure');
    assert.equal(rt.snapshot().awayPolicy.parked.reason,'owner_away');
  } else if(scenario==='on')assert.equal(rt.snapshot().core.job.status,'done');
  else {
    assert.equal(rt.snapshot().awayPolicy.parked.reason,'away_cap');
    assert.ok(rt.snapshot().core.job.completed.length>0 && rt.snapshot().core.job.completed.length<total);
    assert.equal(rt.snapshot().core.job.failure,undefined);assert.deepEqual(rt.snapshot().core.banned,[]);
  }
  assert.equal(sent.filter(a=>!a.online&&a.kind==='mc.reply').length,0);
  const verified=rt.snapshot().core.job.completed.length;
  // Independent persistent player packets AND RCON check every goal cell while
  // the owner remains absent, not reducer-predicted blocks.
  for(let x=0;x<(scenario==='on'?2:4);x++)for(let z=0;z<(scenario==='on'?1:2);z++) {
    const p={x,y:78,z},placed=rt.snapshot().core.job.completed.includes(`${x},78,${z}`);
    await blockViews(view,p,placed?block:'minecraft:air');
  }
  const held=rt.snapshot().core.job.held;
  await handViews(view,held);
  const remaining=12-verified-(held?.count??0);
  const stock=await f.r.run(`data get block ${xyz(source)} Items[{Slot:0b}].count`);
  assert.match(stock,new RegExp(`: ${remaining}$`),'RCON source + world + hand conserve 12');
  await Promise.all([once(witness.bot,'forcedMove',{signal:AbortSignal.timeout(10000)}),f.r.run('tp AwayWitness -6 78 5')]);
  const Vec=witness.bot.entity.position.constructor;
  const win=await witness.bot.openContainer(witness.bot.blockAt(new Vec(source.x,source.y,source.z)));
  try{await until(()=>win.containerItems().reduce((n,s)=>n+s.count,0)===remaining);}finally{await win.close();}
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
  returning=true;f.o=await owner();
  f.o.bot.on('messagestr',line=>{
    if(line.includes('cells verified.')){observed.push(line);shownAt??=performance.now();}
  });ready=true;
  await until(()=>returnAt!==null);
  rt.observe({owner:actualOwner});await rt.drain(deliver);
  await until(()=>shownAt!==null);
  assert.ok(shownAt-returnAt>=0 && shownAt-returnAt<=5000,`return to shown ${shownAt-returnAt}ms`);
  assert.equal(observed.length,1);assert.match(observed[0],new RegExp(`${verified} / ${total} cells verified`));
  assert.equal(rt.snapshot().awayPolicy.summary.status,'shown');
  rt.observe({owner:actualOwner});await rt.drain(deliver);await sleep(300);
  assert.equal(observed.length,1,'one return summary, not a retry');
  const expectedReason=scenario==='on'?'Build complete':scenario==='cap'?'away cap':'while you were away';
  assert.ok(observed[0].includes(expectedReason));
  assert.equal(new Set(sent.map(a=>a.id)).size,sent.length);
  assert.deepEqual(f.c.violations,[]);if(fault)throw fault;
  const diagnostics={scenario,total,verified,offlineActions:sent.filter(a=>!a.online).length,
    offlineReplies:0,modelCalls:0,summaries:observed.length,shownWithinMs:shownAt-returnAt,threeViews:true,
    scope:'reference fixture, not production custody or host'};
  t.diagnostic?.(JSON.stringify(diagnostics));
  return {wire:{verified,total,offlineReplies:0,modelCalls:0,summaries:sent.filter(a=>a.kind==='mc.reply').length,violations:f.c.violations.length},
    owner:{displays:observed.length,withinFiveSeconds:shownAt-returnAt<=5000,summaryLatencyMs:shownAt-returnAt,exactProgress:true},
    server:{exactCells:verified,conservedItems:12,noDrops:true},diagnostics};
}

export function awaySession(story,{dataClass='minor',replayPath}={}) {
  if(replayPath)replayPath=capturePath(replayPath);
  const cleanup=[];let preparation,closed=false,capture;
  const observeStep=replayPath?(event,before,actual)=>{
    if(closed)throw Error('away fixture closed');
    capture??=new StoryCapture(replayPath,{body:event.body,mind:'reference-away',
      initialMemory:{body:event.body,state:before,control:null}});
    const recorded=capture.advance({kind:'away.input',body:event.body,payload:{input:event,checkpoint:before}});
    if(!isDeepStrictEqual(recorded,awayOutput(event.body,actual))){
      capture.invalidate();throw Error('away capture binding mismatch');
    }
  }:undefined;
  const register=fn=>{
    let ran=false;
    const close=async()=>{if(ran)return;ran=true;await fn();};
    cleanup.push(close);if(closed)void close();
  };
  return {async collect(step,{signal}) {
    signal.throwIfAborted();if(closed)throw new Error('away fixture closed');
    preparation??=runAwayScenario({after:register},'on',{dataClass,signal,observeStep});
    const result=await preparation;signal.throwIfAborted();return result[step.view];
  },async close() {closed=true;
    const errors=[];
    for(const fn of [...cleanup].reverse())try{await fn();}catch(error){errors.push(error);}
    try{await preparation;}catch{}
    for(const fn of [...cleanup].reverse())try{await fn();}catch(error){errors.push(error);}
    try{capture?.finish();}catch(error){errors.push(error);}
    if(errors.length)throw new AggregateError(errors,'away cleanup/capture failed');
  },replay:()=>capture?.info()??(replayPath?{status:'incomplete'}:undefined)};
}