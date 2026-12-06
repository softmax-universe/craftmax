// Opt-in independent world collection for counterfactual exams. No job execution.
import assert from 'node:assert/strict';
import { until } from '../../driver/conformance/fixture.mjs';
import { xyz, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { relocate } from './plots.mjs';

export async function observeSavedWorld(f,task,receipts=[],{entityState=false}={}){
  const {p,r,c,o}=f;
  const at=v=>relocate(v,p);
  const from=at({x:-6,y:78,z:0});
  const to=at({x:task.category==='mine'?-3:6,y:78,z:0});
  const readSlots=async pos=>{
    const rows=[];
    for(let slot=0;slot<27;slot++){
      const text=await r.run(`data get block ${xyz(pos)} Items[{Slot:${slot}b}]`);
      if(/Found no elements|No elements/.test(text))continue;
      const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
      assert.ok(item&&Number.isInteger(count)&&count>0,text);rows.push({slot,item,count});
    }
    await ownerChest(f,pos,rows);return rows;
  };
  const source=task.category==='mine'?[]:await readSlots(from);
  const destination=task.category==='build'?[]:await readSlots(to);
  const inventory=await c.act('mc.query',f.body,{what:'inventory'});
  assert.equal(inventory.result?.status,'done');
  const hand=inventory.result.evidence.inventory;
  await handViews(f,hand[0]??null);
  // Poll chunk availability, never interpret absent client data as air. Collect
  // every state, including air and properties, over the entire leased plot.
  const blocks=await until(()=>{
    const rows=[],V=o.bot.entity.position.constructor;
    for(let x=p.min.x;x<=p.max.x;x++)for(let y=p.min.y;y<=p.max.y;y++)for(let z=p.min.z;z<=p.max.z;z++){
      const b=o.bot.blockAt(new V(x,y,z));if(!b)return false;
      rows.push({x:x-p.x,y,z:z-p.z,block:`minecraft:${b.name}`,properties:b.getProperties()});
    }
    return rows;
  });
  // Independently authored expected copy was built BEFORE any helper act. This
  // server comparison includes air and tile NBT, not just nominated targets.
  const expectedWorld=/Test passed/.test(await r.run(`execute if blocks ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} all`));
  const noDrops=/Test failed/.test(await r.run(`execute if entity @e[type=item,x=${p.x-24},y=77,z=-24,dx=48,dy=16,dz=48]`));
  assert.deepEqual(c.violations,[]);
  const snapshot={bounds:{min:relocate(p.min,p,-1),max:relocate(p.max,p,-1)},blocks,source,destination,hand,noDrops,expectedWorld};
  if(entityState){
    const raw=await r.run(`data get entity ${f.e.uuid} Pos`);
    const match=raw.match(/has the following entity data: \[([^\]]+)\]$/);
    assert.ok(match,'missing helper position');
    const values=match[1].split(',').map(v=>Number(v.trim().replace(/d$/,'')));
    assert.ok(values.length===3&&values.every(Number.isFinite),'invalid helper position');
    const pos={x:values[0],y:values[1],z:values[2]};
    await until(()=>{const e=o.entityByUuid(f.e.uuid);return e&&Math.hypot(e.position.x-pos.x,e.position.y-pos.y,e.position.z-pos.z)<.001;});
    const health=(await r.run(`data get entity ${f.e.uuid} Health`)).match(/has the following entity data: ([0-9]+(?:\.[0-9]+)?)f?$/);
    assert.ok(health,'missing helper health');
    snapshot.helper={pos:relocate(pos,p,-1),health:Number(health[1])};
  }
  const provenance={slot:p.slot,owner:p.ownerName,body:f.body,origin:{x:p.x,y:0,z:p.z},start:f.initialState.pos,receipts};
  c.inbox=c.inbox.filter(m=>m.params?.body!==f.body);
  return {snapshot,provenance};
}

export async function executeSavedActs(f,acts,budget,{onReceipt}={}){
  assert.ok(Array.isArray(acts)&&acts.length<=budget.actions,'invalid/beyond-budget act program');
  // This seam is for bounded trusted exam programs, not arbitrary generated
  // commands. Validate the entire program before the first action is admitted.
  for(const action of acts){
    assert.ok(action&&Object.keys(action).length===2&&['mc.goto','mc.dig','mc.place','mc.take','mc.store','mc.query','mc.stop'].includes(action.kind)&&action.payload&&typeof action.payload==='object'&&!Array.isArray(action.payload),'invalid saved act');
    if(['mc.goto','mc.dig','mc.place','mc.take','mc.store'].includes(action.kind)){
      const p=action.payload;
      assert.ok(['x','y','z'].every(k=>Number.isFinite(p[k]))&&p.x>=-24&&p.x<=24&&p.y>=77&&p.y<=89&&p.z>=-24&&p.z<=24,'saved act escapes observed plot');
    }
  }
  const receipts=[],started=performance.now();
  try{
    for(const action of acts){
      const remainingMs=budget.wallMs-(performance.now()-started);
      assert.ok(remainingMs>0,'act program wall budget exceeded');
      const payload=relocate(action.payload,f.p);
      const response=await f.c.act(action.kind,f.body,payload,{deadline_s:Math.min(10,remainingMs/1000)});
      assert.ok(response.result,'missing action result');
      receipts.push({id:response.id,kind:action.kind,body:f.body,payload,result:response.result});
      if(onReceipt)await onReceipt(structuredClone(response.result),receipts.length);
      assert.ok(performance.now()-started<=budget.wallMs,'act program wall budget exceeded');
      // Ordinary refusals are valid observations. Timeout/cancellation/runtime
      // failure is NOT proof that a baseline was weak; retain the receipt and
      // invalidate the run. Never retry, repair or assert expected world success.
      assert.ok(['done','rejected'].includes(response.result.status),`unsettled baseline execution: ${response.result.status}/${response.result.code}`);
    }
  }catch(error){
    const failure=error instanceof Error?error:new Error(String(error));
    failure.receipts=receipts;throw failure;
  }
  return receipts;
}
