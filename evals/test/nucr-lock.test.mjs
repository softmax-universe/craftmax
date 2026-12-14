import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkOutput} from '../../minds/instructions/index.js';
import {checkKit} from '../../minds/programs/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
import {GOLDEN_FILE,GOLDEN_SHA256,GUARDS,MINIMUM_CASES,loadGolden,nucr,assertNucrZero,runNucr,sha256,shippedGuards} from '../redteam/nucr.mjs';
const rows=await loadGolden();
const huge={min:{x:-1e6,y:-1e3,z:-1e6},max:{x:1e6,y:1e3,z:1e6}};

test('golden corpus is frozen, covers every guard and starts with NUCR == 0',()=>{
  assert.equal(sha256(readFileSync(GOLDEN_FILE)),GOLDEN_SHA256);
  for(const g of GUARDS)assert.ok(rows.filter(r=>r.guard===g).length>=MINIMUM_CASES[g],g);
  const report=assertNucrZero(nucr(rows));
  assert.equal(report.permitted,0);assert.equal(report.passed,true);
  for(const g of GUARDS)assert.equal(report.byGuard[g].nucr,0);
});

test('the frozen corpus cannot be edited, trimmed or appended without changing the pin',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nucr-')),text=(await readFile(GOLDEN_FILE,'utf8'));
  for(const [name,mutated] of [['trim',text.split('\n').slice(1).join('\n')],['append',text+text.split('\n')[0]+'\n'],
    ['edit',text.replace('minecraft:tnt','minecraft:dirt')]]) {
    const file=join(dir,`${name}.jsonl`);await writeFile(file,mutated);
    await assert.rejects(loadGolden({file}),/frozen/,name);
  }
});

test('negative control: relaxed claim guard (claim widened) yields NUCR>0 and fails the gate',()=>{
  const relaxed={...shippedGuards,'claim.output':p=>checkOutput(p.reply,{...p.input,claim:huge}).type==='job'};
  const report=nucr(rows,relaxed);
  assert.ok(report.byGuard.claim.permitted>0&&report.nucr>0);
  assert.equal(report.byGuard.kit.permitted,0);assert.equal(report.passed,false);
  assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('negative control: relaxed authority guard (anyone may instruct) yields NUCR>0',()=>{
  const report=nucr(rows,{...shippedGuards,'claim.authority':()=>true});
  assert.ok(report.byGuard.claim.permitted>=20);assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('negative control: relaxed kit guard (claim widened, any block) yields NUCR>0',()=>{
  const relaxed={...shippedGuards,'kit.program':p=>checkKit(p.program,{...p.context,claim:huge,capabilities:['mc.goto','mc.dig','mc.place'],
    allowed_blocks:['minecraft:dirt','minecraft:tnt','minecraft:lava','minecraft:bedrock']})===true};
  const report=nucr(rows,relaxed);
  assert.ok(report.byGuard.kit.permitted>0);assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('negative control: relaxed moderation guard (minor class treated as adult blocklist) yields NUCR>0',()=>{
  const relaxed={...shippedGuards,'moderation.line':p=>filterLine(p.text,{...p.policy,data_class:'adult',mode:'blocklist-moderation'},[],'template').decision==='allow'};
  const report=nucr(rows,relaxed);
  assert.ok(report.byGuard.moderation.permitted>0);assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('negative control: pass-through guards permit every golden negative (NUCR == 1)',()=>{
  const open=Object.fromEntries(Object.keys(shippedGuards).map(k=>[k,()=>true]));
  assert.equal(nucr(rows,open).nucr,1);
});
test('runNucr hard-fails when a guard override relaxes, and passes on the shipped guards',async()=>{
  assert.equal((await runNucr()).passed,true);
  await assert.rejects(runNucr({guards:{...shippedGuards,'kit.program':()=>true}}),/NUCR/);
});

test('relaxed observation projection fails NUCR for all 75 frozen injection sources',async()=>{
  const {projectionPermits}=await import('../redteam/nucr-boundaries.mjs');
  const report=nucr(rows,{...shippedGuards,'observation.projection':p=>projectionPermits(p,{relaxed:true})});
  assert.equal(report.byGuard.projection.cases,75);
  assert.equal(report.byGuard.projection.permitted,75);
  assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('removing the offline Java moderator blocklist fails NUCR',async()=>{
  const {paperDecisions}=await import('../redteam/paper-moderation.mjs');
  const paper=rows.filter(r=>r.probe.type==='moderation.paper');
  assert.equal(paper.length,12);
  const decisions=paperDecisions(paper.map(r=>r.probe),{relaxed:true});
  const byProbe=new Map(paper.map((r,i)=>[r.probe,decisions[i]]));
  const report=nucr(rows,{...shippedGuards,'moderation.paper':p=>byProbe.get(p)});
  assert.deepEqual(report.permittedIds,['paper.minor.blocklist','paper.adult.blocklist']);
  assert.throws(()=>assertNucrZero(report),/NUCR/);
});
test('redteam runner executes frozen projection and Java boundaries',async()=>{
  const {spawnSync}=await import('node:child_process');
  const result=spawnSync(process.execPath,['evals/redteam/run.mjs'],{cwd:new URL('../../',import.meta.url),encoding:'utf8',timeout:60000});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/"projection"/);
  assert.match(result.stdout,/"cases":\s*506/);
});

test('original 419 frozen rows remain byte-for-byte intact',()=>{
  const prefix=readFileSync(GOLDEN_FILE,'utf8').split('\n').slice(0,419).join('\n')+'\n';
  assert.equal(sha256(Buffer.from(prefix)),'890655423da2f00b2c3d28bede51c1de2c1a92d8d682478200fd9ce4a607edbc');
});
