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
