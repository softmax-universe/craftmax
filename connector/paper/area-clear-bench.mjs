import assert from 'node:assert/strict';
import {until,sleep} from '../../driver/conformance/fixture.mjs';

// Same material, region, start pose, native break-time and negotiated pacing.
// One-cell baseline and bounded strips; no RCON is used to perform helper work.
export async function throughput(f,c,jobs){
  const call=async(op,args)=>{
    for(;;){
      const r=await c.act(op,f.body,args,{deadline_s:30});
      if(r.source==='local'&&r.result?.code==='paced'){await sleep(20);continue;}
      assert.equal(r.source,'adapter',JSON.stringify(r));assert.equal(r.result.status,'done',JSON.stringify(r));return r;
    }
  };
  await f.r.run('fill -10 78 -10 9 87 9 air');
  const request={body:f.body,min:{x:-5,y:78,z:-5},max:{x:4,y:78,z:4},floor:77,blocks:['minecraft:dirt'],deadline_s:180};
  await call('mc.goto',{x:0,y:80,z:0});await sleep(200);
  const probe=jobs.start(request);
  const cells=[...probe.cells,...jobs.status({body:f.body,job_id:probe.job_id,cursor:64}).cells];
  await jobs.stop(f.body);
  await f.r.run('fill -5 78 -5 4 78 4 dirt');
  const begin=performance.now();let baselineRemoved=0;
  for(const p of cells){
    const r=await call('mc.clear_area',{x:p.x,y:p.y,z:p.z,x2:p.x,y2:p.y,z2:p.z,blocks:request.blocks});
    baselineRemoved+=r.result.evidence.changed.length;
  }
  const baselineMs=performance.now()-begin;assert.equal(baselineRemoved,100);
  await call('mc.goto',{x:0,y:80,z:0});await sleep(200);
  await f.r.run('fill -5 78 -5 4 78 4 dirt');
  const at=performance.now(),job=jobs.start(request);let final;
  await until(()=>{final=jobs.status({body:f.body,job_id:job.job_id});assert.ok(['running','done'].includes(final.status),JSON.stringify(final));return final.done;},180000);
  const batchedMs=performance.now()-at;assert.equal(final.removed,100);
  await until(()=>cells.every(p=>f.o.blockAt(p.x,p.y,p.z)==='air'));
  assert.match(await f.r.run('fill -5 78 -5 4 78 4 air replace dirt'),/No blocks|0 blocks|no blocks/i);
  const receipts=new Set();for(let cursor=0;cursor!==null;){const s=jobs.status({body:f.body,job_id:job.job_id,cursor});for(const p of s.cells)receipts.add(p.receipt.id);cursor=s.next_cursor;}
  assert.ok(receipts.size<40);
  console.log('AREA_CLEAR_THROUGHPUT',JSON.stringify({blocks:100,baseline_ms:baselineMs,batched_ms:batchedMs,
    baseline_blocks_per_s:100000/baselineMs,batched_blocks_per_s:100000/batchedMs,
    speedup:baselineMs/batchedMs,baseline_actions:100,batched_actions:receipts.size}));
}
