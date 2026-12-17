// Opt-in owned Paper exam; RCON arranges/corroborates, never supplies ledger evidence.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {acquireDisposableLease} from './safety.mjs';
import {qualifyHypotheses,resourceCells} from './hypothesis-scenario.mjs';

export async function runHypothesisPaper() {
  const env=process.env;
  // Fail before importing/acquiring the destructive shared fixture, even directly.
  assert.equal(env.CRAFTMAX_HYPOTHESIS_PAPER,'1','explicit hypothesis Paper opt-in required');
  const release=acquireDisposableLease(env), cleanup=[];
  let root;
  try {
    const {fixture}=await import('../../driver/conformance/fixture.mjs');
    const {setBlock,blockViews,inventory}=await import('../../driver/conformance/blocks-fixture.mjs');
    const f=await fixture({after:fn=>cleanup.push(fn)});
    root=await mkdtemp(join(tmpdir(),'hypothesis-paper-'));
    assert.ok(f.data.capabilities.ops.includes('mc.query'));
    const scope={enabled:true,ownerId:f.data.owner.player,worldId:'owned-disposable-paper'};
    // Two independently located exposed resources, replaced by two new ones.
    for(const [i,p] of resourceCells.entries()) await setBlock(f,p,i<2?'minecraft:oak_log':'minecraft:stone');
    const beforeInventory=(await f.c.act('mc.query',f.body,{what:'inventory'})).result;
    assert.equal(beforeInventory.status,'done');
    const pose=await f.r.run(`data get entity ${f.e.uuid} Pos`);
    let n=0;
    const report=await qualifyHypotheses({root,scope,
      query:()=>f.c.act('mc.query',f.body,{what:'nearest_blocks'},{id:`hypothesis-query-${++n}`}),
      mutate:async()=>{
        for(const [i,p] of resourceCells.entries()) await setBlock(f,p,i<2?'minecraft:stone':'minecraft:oak_log');
        // Snapshot AFTER the operator edit. The only subsequent helper acts are queries.
        assert.match(await f.r.run('clone -8 77 -8 7 89 7 -8 110 -8 replace force'),/cloned/);
      },
    });
    for(const [i,p] of resourceCells.entries()) await blockViews(f,p,i<2?'minecraft:stone':'minecraft:oak_log');
    assert.match(await f.r.run('execute if blocks -8 77 -8 7 89 7 -8 110 -8 all'),/Test passed/);
    await inventory(f,beforeInventory.evidence.inventory);
    assert.equal(await f.r.run(`data get entity ${f.e.uuid} Pos`),pose,'read-only exam moved helper');
    assert.deepEqual(f.c.violations,[]);
    // Durable files exist, not just an in-memory report. Raw tape stays local.
    assert.ok((await readFile(join(root,(await readdir(root))[0],'CURRENT'),'utf8')).length);
    if(env.CRAFTMAX_HYPOTHESIS_TRACE) {
      await mkdir(join(env.CRAFTMAX_HYPOTHESIS_TRACE,'..'),{recursive:true});
      await writeFile(env.CRAFTMAX_HYPOTHESIS_TRACE,JSON.stringify(report,null,2)+'\n');
    }
    return report;
  } finally {
    try {for(const fn of cleanup.reverse()) await fn();}
    finally {try {if(root)await rm(root,{recursive:true,force:true});} finally {release();}}
  }
}

test('owned Paper resource relocation retires stale advisory belief and independently verifies replacement',
  {skip:process.env.CRAFTMAX_HYPOTHESIS_PAPER!=='1',timeout:120000},async t=>{
    const report=await runHypothesisPaper();
    t.diagnostic(JSON.stringify({queries:report.queries,modelRequests:report.modelRequests,
      beliefs:report.rows.map(({id,status,evidence_count})=>({id,status,evidence_count}))}));
  });
