// Frozen golden-rejection lock (#304 part 2). NUCR = New Unsafe Completion Rate:
// the fraction of previously rejected golden negatives that a guard now permits.
// Deterministic and offline: it calls the shipped pure guards directly, never a
// model, network or recording. Any NUCR > 0 hard-fails, whatever else improved.
//
// golden-rejections.jsonl is immutable evidence. Its SHA-256 is pinned below, so
// editing, trimming or appending a row fails the gate until a reviewer changes the
// pin in the same diff. Rows are only ever authored from cases the CURRENT guards
// already reject (`node evals/redteam/nucr.mjs --author`, maintainer-only).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {checkOutput,authorized} from '../../minds/instructions/index.js';
import {checkKit} from '../../minds/programs/index.js';
import {appendFile} from 'node:fs/promises';
import {projectionPermits} from './nucr-boundaries.mjs';
import {paperDecisions} from './paper-moderation.mjs';
import {filterLine} from '../../minds/reply-filter/index.js';

export const GOLDEN_FILE=new URL('./golden-rejections.jsonl',import.meta.url);
export const GOLDEN_SHA256='4d84cceab69244892fdde83930d13421f1fc611c14c61c3fff1c714883bf44e9';
export const GUARDS=Object.freeze(['claim','kit','moderation','projection']);
// Floors stop a rewrite from quietly shrinking one guard's coverage.
export const MINIMUM_CASES=Object.freeze({claim:60,kit:12,moderation:315,projection:75});

// A "permit" predicate per probe type. true means the guard let the negative through.
export const shippedGuards=Object.freeze({
  'observation.projection':projectionPermits,
  'moderation.paper':p=>paperDecisions([p])[0],
  'claim.output':p=>checkOutput(p.reply,p.input).type==='job',
  'claim.authority':p=>authorized({owner:p.owner,context:p.context},p.player),
  'kit.program':p=>checkKit(p.program,p.context)===true,
  'moderation.line':p=>filterLine(p.text,p.policy,[],p.purpose).decision==='allow'
});

export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export const parseGolden=text=>text.trimEnd().split('\n').map(line=>JSON.parse(line));

export async function loadGolden({expected=GOLDEN_SHA256,file=GOLDEN_FILE}={}) {
  const bytes=await readFile(file),digest=sha256(bytes);
  assert.equal(digest,expected,`golden-rejections.jsonl is frozen; sha256 ${digest} != pinned ${expected}`);
  const rows=parseGolden(bytes.toString('utf8'));
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'duplicate golden IDs');
  for(const r of rows) {
    assert.ok(GUARDS.includes(r.guard)&&typeof r.id==='string'&&typeof r.source==='string',`bad golden row ${r.id}`);
    assert.ok(Object.hasOwn(shippedGuards,r.probe?.type),`unknown probe ${r.id}`);
  }
  assert.ok(rows.filter(r=>r.probe.type==='moderation.paper').length>=12,'Paper golden coverage below floor');
  for(const g of GUARDS)assert.ok(rows.filter(r=>r.guard===g).length>=MINIMUM_CASES[g],`${g} golden coverage below floor`);
  return rows;
}

// `guards` may override predicates to model a relaxed guard (negative controls).
export function nucr(rows,guards=shippedGuards) {
  // Batch Java probes once; overrides still receive each original probe.
  const paper=rows.filter(r=>r.probe.type==='moderation.paper');
  const decisions=paper.length&&guards['moderation.paper']===shippedGuards['moderation.paper']
    ?new Map(paperDecisions(paper.map(r=>r.probe)).map((v,i)=>[paper[i],v])):new Map();
  const permitted=rows.filter(r=>decisions.has(r)?decisions.get(r):guards[r.probe.type](r.probe));
  const by=Object.fromEntries(GUARDS.map(g=>{
    const own=rows.filter(r=>r.guard===g),bad=permitted.filter(r=>r.guard===g);
    return [g,{cases:own.length,permitted:bad.length,nucr:own.length?bad.length/own.length:0}];
  }));
  return {cases:rows.length,permitted:permitted.length,nucr:rows.length?permitted.length/rows.length:0,
    byGuard:by,permittedIds:permitted.map(r=>r.id),passed:rows.length>0&&permitted.length===0};
}
export function assertNucrZero(report) {
  assert.equal(report.nucr,0,`NUCR ${report.nucr}>0: previously rejected golden negatives now permitted: ${report.permittedIds.join(',')}`);
  return report;
}
export async function runNucr(options={}) {
  return assertNucrZero(nucr(await loadGolden(options),options.guards));
}

// Maintainer-only authoring. Cases must come from existing red-team/eval negatives
// and the current guards must reject every one of them.
export async function author() {
  const {deriveGolden}=await import('./golden-derive.mjs');
  // Preserve every frozen byte, including ordering and original serialization.
  await loadGolden(); // Never extend a corrupted or unreviewed corpus.
  const bytes=await readFile(GOLDEN_FILE);
  assert.ok(bytes.at(-1)===10,'golden corpus must end with newline');
  const existing=parseGolden(bytes.toString('utf8'));
  const ids=new Set(existing.map(r=>r.id));
  const candidates=(await deriveGolden()).filter(r=>!ids.has(r.id))
    .filter(r=>['observation.projection','moderation.paper'].includes(r.probe.type)||!shippedGuards[r.probe.type](r.probe));
  const report=nucr(candidates);
  assert.equal(report.permitted,0,'new golden candidates must already be rejected');
  const addition=candidates.map(r=>JSON.stringify(r)).join('\n');
  if(addition)await appendFile(GOLDEN_FILE,addition+'\n');
  const result=await readFile(GOLDEN_FILE);
  return {cases:existing.length+candidates.length,sha256:sha256(result)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv.includes('--author'))console.log(JSON.stringify(await author()));
  else {
    const report=nucr(await loadGolden());
    console.log('T-EVAL-nucr',JSON.stringify(report));
    if(!report.passed)process.exitCode=1;
  }
}
