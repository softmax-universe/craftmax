import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { stuckStory } from './story.mjs';
import { journalStep, keyOf, stepOf, hash, validateJournal } from './journal.mjs';
import { buildTimeline, renderTimeline, readNDJSON } from '../timeline.mjs';
const clone=value=>structuredClone(value);
const root=resolve(import.meta.dirname,'../..');
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'timeline-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const log=join(dir,'wire.jsonl'),journal=join(dir,'mind.jsonl');
  const story=stuckStory(log,journal),rows=readNDJSON(log),records=readNDJSON(journal);
  return {dir,log,journal,story,rows,records};
}
function duplicate(f, body, session, owner=f.records[0].owner, offset=0) {
  const rows=clone(f.rows).map(r=>{r.body=body;r.session=session;r.at+=offset;if(r.payload.message?.params)r.payload.message.params.body=body;return r;});
  const records=clone(f.records).map(r=>({...r,body,session,owner}));
  return {rows,records};
}

test('T-VIZ-timeline: real small-job reducer stuck story emits help, exactly one queue entry with cause stuck/come',t=>{
  const f=fixture(t),view=buildTimeline(f.rows,f.records,{body:f.story.body});
  assert.match(f.story.help,/stuck/);
  assert.equal(view.triage.length,1);assert.equal(view.triage[0].cause,'stuck');assert.equal(view.triage[0].job_kind,'come');
  assert.equal(view.groups.length,1);assert.equal(view.timelines[0].rows.length,f.rows.length);
  assert.match(renderTimeline(view),/Needs-help queue \(1\)/);
});
test('CLI exact contract generates private standalone HTML and refuses overwrite',t=>{
  const f=fixture(t),out=join(f.dir,'timeline.html');
  const args=['ops/timeline.mjs',f.log,'--body',f.story.body,'--journal',f.journal,'--out',out];
  let result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/1 needs-help entries/);
  assert.equal(statSync(out).mode&0o777,0o600);
  const html=readFileSync(out,'utf8');assert.match(html,/<!doctype html>/);assert.doesNotMatch(html,/<script|<link|<img|<iframe|<form|https?:\/\/|url\(/i);
  result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});assert.equal(result.status,1);assert.equal(readFileSync(out,'utf8'),html);
  rmSync(out);
  const defaultResult=spawnSync(process.execPath,[join(root,'ops/timeline.mjs'),f.log,'--body',f.story.body],{cwd:f.dir,encoding:'utf8'});
  assert.equal(defaultResult.status,0,defaultResult.stderr);
  assert.match(readFileSync(out,'utf8'),/Queue unavailable/);
});
test('bare wire logs show chronology but never infer help from stuck or a refused action',t=>{
  const f=fixture(t),view=buildTimeline(f.rows,[],{body:f.story.body});
  assert.equal(view.triage.length,0);assert.equal(view.owner,null);
  assert.match(renderTimeline(view),/Queue unavailable/);
});
test('event, decision, recorded model, action, receipt and line retain causal ordering and safe details',t=>{
  const f=fixture(t),view=buildTimeline(f.rows,f.records,{body:f.story.body}),rs=view.timelines[0].rows;
  assert.deepEqual(rs.slice(1,5).map(r=>r.kind),['wire','decision','model_call','wire']);
  assert.equal(rs[4].cause,rs[2].step);
  assert.ok(rs.some(r=>r.method==='mc.reply'));assert.ok(rs.some(r=>r.status==='done'&&r.code==='shown'));
  const html=renderTimeline(view);assert.match(html,/Recorded model input\/output fingerprint/);assert.match(html,/Causal parent/);
  assert.doesNotMatch(html,/recorded fixture request|recorded fixture reply|come here|Please help/);
});
test('privacy is a closed projection even for schema-valid malicious raw player/credential prose',t=>{
  const f=fixture(t);const secret='PRIVATE_PLAYER_TOKEN_<script>alert(1)</script>';
  const rows=clone(f.rows);
  for(const row of rows){
    row.server=secret;row.session=secret;row.correlation_id=secret;
    const m=row.payload.message;
    if(m?.params)Object.assign(m.params,{owner:{id:'p_OTHER',name:secret},entities:[{player:'p_OTHER',name:secret}],text:secret,token:secret,position:{x:123,y:99,z:45}});
    if(m?.method)m.method=secret;
    if(m?.result)Object.assign(m.result,{code:secret,status:secret,evidence:{player:'p_OTHER',text:secret}});
  }
  // Keep the causal protocol roles while attempting unrestricted values/keys.
  const records=clone(f.records).map(r=>({...r,session:secret}));
  const view=buildTimeline(rows,records,{body:f.story.body}),html=renderTimeline(view);
  for(const raw of [secret,'p_OTHER',f.story.owner,f.story.body,'fixture-come','position','entities'])assert.ok(!html.includes(raw),raw);
  assert.doesNotMatch(html,/<script|alert\(1\)/);assert.match(html,/unknown/);
  assert.equal(view.owner,`owner-${hash(f.story.owner)}`);
});
test('queue groups repeated causes, is time-sorted, and includes only selected owner helpers',t=>{
  const f=fixture(t),same=duplicate(f,'h_second','session-two',undefined,1000),other=duplicate(f,'h_foreign','session-three',`owner-${hash('p_other')}`,-1000);
  const view=buildTimeline([...f.rows,...same.rows,...other.rows],[...other.records,...same.records,...f.records],{body:f.story.body});
  assert.equal(view.triage.length,2);assert.equal(view.groups.length,1);assert.equal(view.groups[0].entries.length,2);
  assert.deepEqual(view.triage.map(r=>r.helper),[keyOf(f.story.body),keyOf('h_second')]);
  assert.equal(view.timelines.length,2);assert.doesNotMatch(renderTimeline(view),new RegExp(keyOf('h_foreign')));
  for(const entry of view.triage)assert.ok(renderTimeline(view).includes(`id="${entry.step}"`));
});
test('latest transition clears old help, repeated sessions do not duplicate helper, wall-clock regression does not reorder causality',t=>{
  const f=fixture(t),again=duplicate(f,f.story.body,'session-two',undefined,-1000);
  const view=buildTimeline([...f.rows,...again.rows],[...f.records,...again.records],{body:f.story.body});
  assert.equal(view.triage.length,1);assert.equal(view.triage[0].step,stepOf(again.rows.find(r=>r.seq===again.records.at(-1).seq)));
  const done={...again.records.at(-1),seq:again.rows.at(-1).seq,state:'done',cause:'unknown',help_emitted:false};
  assert.equal(buildTimeline([...f.rows,...again.rows],[...f.records,...again.records,done],{body:f.story.body}).triage.length,0);
});
test('journal rejects foreign/missing anchors, duplicate records, unknown fields/enums and changed owner',t=>{
  const f=fixture(t);
  for(const patch of [{seq:999},{body:'h_wrong'},{private_text:'PII'},{cause:'raw reason'},{job_kind:'raw job'},{owner:'p_raw'},{help_emitted:'true'}]){
    const records=clone(f.records);Object.assign(records.at(-1),patch);assert.throws(()=>buildTimeline(f.rows,records,{body:f.story.body}));
  }
  assert.throws(()=>validateJournal([...f.records,f.records[0]],f.rows));
  const changed=clone(f.records);changed.at(-1).owner=`owner-${hash('p_new_owner')}`;
  assert.throws(()=>buildTimeline(f.rows,changed,{body:f.story.body}),/ambiguous/);
});
test('malformed/gapped/truncated logs and symlinks fail closed without leaking input in CLI errors',t=>{
  const f=fixture(t);const bad=join(f.dir,'SECRET_PLAYER.jsonl');
  writeFileSync(bad,'{"SECRET_PLAYER":');assert.throws(()=>readNDJSON(bad),/incomplete/);
  let result=spawnSync(process.execPath,['ops/timeline.mjs',bad,'--body','SECRET_PLAYER'],{cwd:root,encoding:'utf8'});
  assert.equal(result.status,1);assert.doesNotMatch(result.stderr,/SECRET_PLAYER/);
  const rows=clone(f.rows);rows[0].seq=99;assert.throws(()=>buildTimeline(rows,f.records,{body:f.story.body}));
  const link=join(f.dir,'link');symlinkSync(f.log,link);assert.throws(()=>readNDJSON(link));
  assert.throws(()=>buildTimeline(f.rows,f.records,{body:'h_absent'}),/absent/);
});
test('journalStep requires actual matching reducer helper and emits no transition on repeated state',t=>{
  const f=fixture(t),row=f.rows[0];
  const memory={body:row.body,job:{id:'job',kind:'come',status:'running'}};
  const output={memory:{...memory,job:{...memory.job,status:'needs-help'}},actions:[{body:row.body,kind:'mc.reply'}]};
  assert.throws(()=>journalStep(row,{body:'other'},memory,output,{owner:f.story.owner}),/mismatch/);
  assert.throws(()=>journalStep(row,{body:row.body},memory,output,{owner:'raw name'}),/owner/);
  assert.equal(journalStep(row,{body:row.body},memory,{memory,actions:[]},{owner:f.story.owner}),null);
});
test('original action-ID lookup selects the helper and refuses absent/ambiguous IDs',t=>{
  const f=fixture(t),out=join(f.dir,'action.html');
  const id=f.rows.find(r=>r.direction==='to_adapter').payload.message.id;
  const run=id=>spawnSync(process.execPath,['ops/timeline.mjs',f.log,'--action',id,'--out',out],{cwd:root,encoding:'utf8'});
  assert.equal(run(id).status,0);assert.match(readFileSync(out,'utf8'),new RegExp(keyOf(f.story.body)));rmSync(out);
  assert.equal(run('absent').status,1);
  const again=duplicate(f,'h_second','session-two');
  writeFileSync(f.log,[...f.rows,...again.rows].map(r=>JSON.stringify(r)+'\n').join(''));
  assert.equal(run(id).status,1);
});

test('replay/inspection command uses helper fingerprint, never raw body or filesystem path',t=>{
  const f=fixture(t),out=join(f.dir,'replay.html');const helper=keyOf(f.story.body);
  const result=spawnSync(process.execPath,['ops/timeline.mjs',f.log,'--body-key',helper,'--journal',f.journal,'--out',out],{cwd:root,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);const html=readFileSync(out,'utf8');
  assert.match(html,/--body-key helper-/);assert.match(html,/&lt;private-log&gt;/);assert.ok(!html.includes(f.log));assert.ok(!html.includes(f.story.body));
});
