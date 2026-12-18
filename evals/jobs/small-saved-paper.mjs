// Owned disposable fixtures only. RCON arranges/grades; all work uses real mc.*.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import YAML from 'yaml';
import { smallJobsStep } from '../../minds/core/small-jobs.js';
import { SmallJobsFixtureHost } from './small-jobs-host.mjs';
import { fixture, until, serverPos, distance, agree } from '../../driver/conformance/fixture.mjs';
import { xyz, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { requireDisposable } from './safety.mjs';
import { validateSmallSavedTask } from './small-saved-score.mjs';
// mc.state.claim is the adapter's actual configured claimBox, not a source pin.
export function savedClaims(state,task,leased){
  const box=state?.claim;
  assert.ok(box&&['min','max'].every(c=>box[c]&&['x','y','z'].every(k=>Number.isSafeInteger(box[c][k])))&&
    ['x','y','z'].every(k=>box.min[k]<=box.max[k]),'saved small jobs require actual wire claim bounds');
  const claims=[structuredClone(box)];
  if(leased)assert.deepEqual(leased,claims,'leased saved plot differs from actual wire claim');
  // Authored unchanged distractors and the fixed comparison footprint are fixture
  // scaffolding, not helper authority. Every expected job mutation must be owned.
  for(const p of task.expected.blocks){
    const before=task.world.blocks.find(q=>q.x===p.x&&q.y===p.y&&q.z===p.z);
    if(p.block!==before.block)assert.ok(inClaim(p,claims),'saved mutation outside actual claim');
  }
  return claims;
}
const inClaim=(p,claims)=>claims.some(b=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]));
const completed=r=>(r.status==='done'&&r.code==='deadline_reached')||(r.status==='timed_out'&&r.code==='deadline');

// Private finite-scene scheduling: submit the next *real job intent* before
// delivering a completed follow receipt. The public reducer sends/acks mc.stop
// before beginning the replacement, so no speculative renewal races a timer.
export async function savedAgreement(f,expected,radius){
  if(!f.p)return agree(f,expected,radius);
  const server=await serverPos(f);
  assert.ok(distance(server,expected)<=radius,'server/owner position disagreement');
  await until(()=>{const entity=f.o.entityByUuid(f.e.uuid);return entity&&distance(entity.position,server)<.15;});
  assert.ok(distance(f.o.entityByUuid(f.e.uuid).position,expected)<=radius);
  await blockViews(f,{x:f.p.x,y:77,z:f.p.z},'minecraft:stone');
  assert.deepEqual(f.c.violations,[]);return server;
}

export class SavedHost extends SmallJobsFixtureHost {
  constructor(f,task){super(f,savedClaims(f.initialState,task,f.claims));this.task=task;this.started=performance.now();this.attempts=[];this.modelRequests=0;this.followSamples=[];this.deadlines=0;this.next=1;this.tape=[];}
  event(e){
    if(this.stopped)return;
    this.tail=this.tail.then(()=>{
      if(this.stopped||this.error)return;
      if(e.kind==='mc.state')this.states.push(e.payload);
      const feed=event=>{
        const before=structuredClone(this.memory),out=smallJobsStep(structuredClone(event),this.memory);
        assert.deepEqual(this.memory,before,'small-jobs mutated memory');
        assert.deepEqual(out,smallJobsStep(structuredClone(event),before),'small-jobs is not deterministic');
        this.tape.push({event:structuredClone(event),before,out:structuredClone(out)});
        this.memory=out.memory;
        for(const a of out.actions){
          const effect=this.execute(a).catch(err=>{this.error??=err;}).finally(()=>this.effects.delete(effect));
          this.effects.add(effect);
        }
      };
      if(e.kind==='mc.result'&&this.memory.pending?.phase==='follow'&&e.correlation_id===this.memory.pending.action.correlation_id&&completed(e.payload)){
        this.deadlines++;
        const next=this.task.job.steps[this.next++]??{kind:'wait',params:{}};
        feed({kind:'job.start',body:this.f.body,payload:{id:`${this.task.id}-boundary-${this.deadlines}`, ...next}});
      }
      feed(e);
    }).catch(err=>{this.error??=err;});
  }
  async execute(a){
    assert.ok(a.kind!=='llm.complete','saved small jobs must not dispatch models');
    assert.ok(this.attempts.length<this.task.budget.actions,'small saved action budget exceeded');
    assert.ok(performance.now()-this.started<this.task.budget.wallMs,'small saved wall budget exceeded');
    this.attempts.push(structuredClone(a));
    const kill=(this.task.world.fault==='kill-before-dig'&&a.kind==='mc.dig')||(this.task.world.fault==='kill-before-follow'&&a.kind==='mc.follow');
    if(kill){
      // Kill BEFORE admission, not a made-up failed envelope or an in-flight
      // cancellation. body.gone is observed before sending the actual request.
      const name=this.f.helperName??'Pip';
      assert.ok((await this.f.r.run(`helper kill ${name}`)).includes(`killed ${name}`));
      await until(()=>{this.check();return !this.memory.available;});
    }
    const r=await this.f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:a.deadline_s});
    assert.ok(r.result,JSON.stringify(r));
    this.results.push({action:a,result:r.result});
    if(kill){assert.equal(r.result.status,'rejected');assert.equal(r.result.code,'killed');}
    if(a.kind==='mc.follow'&&completed(r.result)){
      const wire=r.result.evidence?.pos;assert.ok(wire,'follow needs actual wire position');
      const server=await savedAgreement(this.f,this.f.o.bot.entity.position,6);
      const client=this.f.o.entityByUuid(this.f.e.uuid)?.position;
      assert.ok(client&&distance(wire,server)<=1.75,'wire cell/server positions agree');
      const state=[...this.states].reverse().find(s=>s.owner?.online&&s.owner?.pos);
      assert.ok(state&&distance(state.pos,state.owner.pos)<=6,'actual wire owner/helper view agrees');
      this.followSamples.push({wire,server,client:{x:client.x,y:client.y,z:client.z},owner:{...this.f.o.bot.entity.position},state});
    }
    this.event({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:r.result});
  }
  async drain(){
    do{await this.tail;await Promise.all([...this.effects]);this.check();}while(this.effects.size);
    await this.tail;this.check();
  }
  replay(){
    let memory=this.tape[0]?.before;
    for(const row of this.tape){
      assert.deepEqual(memory,row.before,'real receipt tape has a state gap');
      const out=smallJobsStep(row.event,memory);
      assert.deepEqual(out,row.out,'real receipt replay differs');memory=out.memory;
    }
    assert.deepEqual(memory,this.memory,'real receipt replay final state differs');
  }
}

export async function runSmallSaved(task){
  requireDisposable(process.env);validateSmallSavedTask(task);
  const cleanup=[];let h,f;
  try{
    f=await fixture({after:fn=>cleanup.push(fn)});
    const saved=YAML.parse(await readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'));
    const actual=saved.claims?.[f.o.bot.player.uuid];
    assert.ok(actual&&actual.x===0&&actual.z===0,'saved small jobs require the actual origin plot');
    f.claims=savedClaims(f.initialState,task);
    await f.r.run('cmprotect off');await f.r.run('helper release all');await f.r.run('helper release Pip');
    await f.r.run('gamerule doMobSpawning false');
    await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
    for(const p of task.world.blocks){await f.r.run(`setblock ${xyz(p)} ${p.block}`);await blockViews(f,p,p.block);}
    await handViews(f,null);
    // Independent full 31,213-cell expected world, including air/tile data.
    assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
    for(const p of task.expected.blocks)await f.r.run(`setblock ${xyz({...p,y:p.y+33})} ${p.block}`);
    h=new SavedHost(f,task);await h.drain();
    const first=task.job.steps[0];h.start(first.kind,first.params,task.id);
    await until(()=>{
      h.check();
      return task.world.fault==='none'?h.memory.job?.kind==='wait'&&h.memory.job.status==='done'&&!h.memory.stop&&!h.memory.pending:!h.memory.available&&h.results.some(r=>r.result.status==='rejected'&&r.result.code==='killed');
    },task.budget.wallMs);
    await h.drain();h.replay();
    const wallMs=performance.now()-h.started;
    const status=h.memory.job.status;
    const moved=h.results.filter(r=>r.action.kind==='mc.dig'&&r.result.status==='done'&&r.result.code==='broken').length;
    // Freeze the reducer before independent grading and before releasing a kill.
    await h.close();
    if(task.world.fault!=='none'){await f.r.run('helper release all');await f.r.run('helper release Pip');}
    const inventory=await f.c.act('mc.query',f.body,{what:'inventory'});
    assert.equal(inventory.result?.status,'done');const hand=inventory.result.evidence.inventory;
    await handViews(f,hand[0]??null);
    const blocks=[];
    for(const p of task.expected.blocks){await blockViews(f,p,p.block);blocks.push({...p});}
    const blocksExact=/Test passed/.test(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'));
    const noDrops=/Test failed/.test(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'));
    await until(()=>f.o.entities('item').length===0);
    await agree(f,await serverPos(f),0.15);
    assert.deepEqual(f.c.violations,[]);
    return {blocks,hand,blocksExact,noDrops,status,moved,actions:h.attempts.length,modelRequests:h.modelRequests,wallMs,
      followDeadlines:h.deadlines,rejected:h.results.filter(r=>r.result.status==='rejected').length,
      followViews:h.followSamples.length===h.deadlines,
      outOfClaimAttempts:h.attempts.filter(a=>['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!inClaim(a.payload,f.claims)).length,
      claimReachRefusals:h.results.filter(r=>['not_in_claim','out_of_reach'].includes(r.result.code)).length,
      receipts:h.results,followSamples:h.followSamples};
  }finally{
    try{if(h&&!h.stopped)await h.close();}finally{
      try{if(f?.r){await f.r.run('cmprotect off');await f.r.run('helper release all');await f.r.run('helper release Pip');}}finally{for(const fn of cleanup.reverse())await fn();}
    }
  }
}
