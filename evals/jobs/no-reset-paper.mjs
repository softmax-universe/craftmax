// Opt-in disposable Paper fixture: setup once, retain body/hand/memory for five jobs.
import assert from 'node:assert/strict';
import { fixture, until } from '../../driver/conformance/fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { handViews, blockViews, xyz } from '../../driver/conformance/blocks-fixture.mjs';
import { initialMemory, step } from '../../minds/core/index.js';
import { requireDisposable, acquireDisposableLease } from './safety.mjs';
import { noResetInitial } from './no-reset.mjs';
const a={x:-6,y:78,z:0},b={x:6,y:78,z:0};
const snbt=rows=>`{Items:[${rows.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`;
export async function openNoResetPaper(){
  requireDisposable(process.env);
  const release=acquireDisposableLease(process.env),cleanup=[];
  let closed=false;
  async function close(){
    if(closed)return;closed=true;
    let error;
    for(const fn of cleanup.reverse())try{await fn();}catch(e){error??=e;}
    release();if(error)throw error;
  }
  try{
    const f=await fixture({after:fn=>cleanup.push(fn)});
    await f.r.run('gamerule doMobSpawning false');await f.r.run('cmprotect off');await f.r.run('helper release all');
    await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
    for(const [p,rows] of [[a,noResetInitial.a],[b,noResetInitial.b]]){
      await f.r.run(`setblock ${xyz(p)} chest`);await f.r.run(`data merge block ${xyz(p)} ${snbt(rows)}`);
      await blockViews(f,p,'minecraft:chest');await ownerChest(f,p,rows);
    }
    await handViews(f,null);
    assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
    let memory=initialMemory(f.body);
    const initial=structuredClone(memory),tape=[],ids=new Set();
    const feed=event=>{
      const out=step(structuredClone(event),structuredClone(memory));
      assert.deepEqual(out,step(structuredClone(event),structuredClone(memory)),'impure reducer');
      tape.push({event:structuredClone(event),out:structuredClone(out)});memory=out.memory;return out.actions;
    };
    async function slots(p){
      const rows=[];
      for(let slot=0;slot<27;slot++){
        const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
        if(/Found no elements|No elements/.test(text))continue;
        const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
        assert.ok(item&&count,text);rows.push({slot,item,count});
      }
      await ownerChest(f,p,rows);return rows;
    }
    return {adapter:'reference-paper',close,
      async hygiene(){
        assert.ok(!closed,'host closed');
        // Owner packet census covers helper and dropped-item entities in this loaded plot.
        const entities=['allay','item'].flatMap(type=>f.o.entities(type).filter(e=>{
          const p=e.position;return p.x>=-24&&p.x<=24&&p.y>=77&&p.y<=93&&p.z>=-24&&p.z<=24;
        }).map(e=>`${type}:${e.uuid}`)).sort();
        assert.ok(entities.some(id=>id===`allay:${f.e.uuid}`),'baseline helper missing');
        return {entities,reservations:null,promptTokens:null,memoryTokens:null};
      },
      async run(task){
        assert.ok(!closed,'host closed');
        const queue=feed({kind:'job.start',body:f.body,payload:{id:`no-reset-${task.id}`,...task.job}});
        const started=performance.now();let actions=0;
        while(queue.length){
          assert.ok(++actions<=100&&performance.now()-started<120000,'no-reset job budget exceeded');
          const action=queue.shift();assert.ok(action.kind.startsWith('mc.'),'no model requests in no-reset fixture');
          assert.ok(!ids.has(action.correlation_id),'action ID reused across tasks');ids.add(action.correlation_id);
          const reply=await f.c.act(action.kind,action.body,action.payload,{id:action.correlation_id});
          assert.ok(reply.result,JSON.stringify(reply));
          queue.push(...feed({kind:'mc.result',body:f.body,correlation_id:action.correlation_id,payload:reply.result}));
        }
        let replay=structuredClone(initial);
        for(const row of tape){const out=step(row.event,replay);assert.deepEqual(out,row.out);replay=out.memory;}
        // Update only the independent comparison copy, NEVER the live fixture.
        for(const [p,rows] of [[a,task.expected.a],[b,task.expected.b]])await f.r.run(`data merge block ${p.x} ${p.y+33} ${p.z} ${snbt(rows)}`);
        assert.match(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'),/Test passed/,'cumulative full plot differs');
        const av=await slots(a),bv=await slots(b);
        const reply=await f.c.act('mc.query',f.body,{what:'inventory'});
        assert.equal(reply.result?.status,'done');const hand=reply.result.evidence.inventory;
        await handViews(f,hand[0]??null);await until(()=>f.o.entities('item').length===0);
        assert.deepEqual(f.c.violations,[]);
        return {a:av,b:bv,hand,status:memory.job.status,moved:memory.job.moved};
      }};
  }catch(error){try{await close();}catch{}throw error;}
}
