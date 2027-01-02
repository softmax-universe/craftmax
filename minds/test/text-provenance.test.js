import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Preserve main's reviewed host/menu policy after subtracting EXACT additions.
// Basement and away templates cannot extend answer privilege or arbitrary prose.
test('reviewed rules preserve frozen host/menu baseline plus exact basement/away vocabulary',()=>{
  const rules=JSON.parse(readFileSync(new URL('../reply-filter/rules.json',import.meta.url),'utf8'));
  // Factory filing is a reviewed non-completion answer as well as product speech.
  // Subtract only this exact addition; retain both frozen baseline hashes.
  const factory="I don't know how to do that yet. I filed a Factory ticket to add it.";
  for(const key of ['answerApproved','productApproved']) {
    assert.equal(rules[key].filter(s=>s===factory).length,1);
    rules[key]=rules[key].filter(s=>s!==factory);
  }
  // Subtract only the exact reviewed owner-grounding host vocabulary. Preserve
  // every original strict rule and its frozen hashes below; never refresh them.
  const question='Which target do you mean? Look at it and try again.';
  assert.equal(rules.approved[1],question);
  assert.equal(rules.approved.filter(s=>s===question).length,1);
  assert.ok(!rules.answerApproved.includes(question));
  rules.approved.splice(1,1);
  const coordinate='-?[0-9]{1,3}(?:,[0-9]{3}){0,2}';
  const position=`x=${coordinate}, y=${coordinate}, z=${coordinate}`;
  assert.deepEqual(rules.approvedPatterns.slice(0,4),[
    `^Target (?:oak log|stone|dirt|dandelion|scaffolding|block) at ${position}\\.$`,
    `^(?:Owner position|Target cell): ${position}\\.$`,
    `^Target [a-z0-9_.-]{1,32}:[a-z0-9_./-]{1,96} at ${position}\\.$`,
    '^Target entity [a-z0-9_.-]{1,32}:[a-z0-9_./-]{1,96} at distance [0-6]\\.[0-9]{3} blocks\\.$',
  ]);
  rules.approvedPatterns.splice(0,4);
  // New product templates are separately frozen; the pre-existing strict policy
  // and its provenance hash below must remain byte-for-byte JSON equivalent.
  const additions=['Where is the source chest and wall origin, and what width, height and material should I use?',
    'I saved that chest name for your next session.'];
  assert.deepEqual(rules.productApproved.slice(0,2),additions);
  for(const text of additions){assert.equal(rules.productApproved.filter(s=>s===text).length,1);assert.ok(!rules.answerApproved.includes(text));}
  rules.productApproved=rules.productApproved.slice(2);
  const teamRestock='Shared build is waiting for materials. Restock the source chest; the helpers will continue.';
  assert.equal(rules.productApproved.filter(s=>s===teamRestock).length,1);
  assert.ok(!rules.answerApproved.includes(teamRestock));
  rules.productApproved=rules.productApproved.filter(s=>s!==teamRestock);
  assert.equal(createHash('sha256').update(JSON.stringify({approved:rules.productApproved,patterns:rules.productPatterns})).digest('hex'),
    'fa6d4ea8f567b76d2330c50482b49f51e19406f29724853f4cd93fdc08ed9074');
  delete rules.productApproved;delete rules.productPatterns;
  // Adult-only configuration is outside the frozen strict policy. Retain the
  // original hash assertion over EVERY existing strict rule/vocabulary.
  assert.equal(rules.mode,'strict-allowlist');delete rules.mode;
  assert.deepEqual(rules.adultModerationRules.map(r=>r.id),['contact','personal']);
  delete rules.adultModerationRules;

  const exception=['I heard you.','Done following.'];
  assert.deepEqual(rules.approved.slice(0,2),exception);
  for(const text of exception) {
    assert.equal(rules.approved.filter(s=>s===text).length,1);
    assert.ok(!rules.answerApproved.includes(text));
  }
  rules.approved=rules.approved.slice(2);
  const basement=['I will dig the checked basement and haul its dirt.',
    'The basement is dug and its dirt delivered. I am returning to you.',
    'The basement job needs help. I will not retry it.'];
  assert.deepEqual(rules.approved.slice(0,3),basement);
  for(const text of basement){assert.equal(rules.approved.filter(s=>s===text).length,1);assert.ok(!rules.answerApproved.includes(text));}
  rules.approved=rules.approved.slice(3);
  assert.equal(rules.approvedPatterns.length,6);
  assert.equal(rules.approvedPatterns[3],'^Build (?:parked at the away cap|parked while you were away|parked because it was stuck|waiting for materials|still running|stopped safely): [0-9]{1,7} / [0-9]{1,7} cells verified\\.$');
  rules.approvedPatterns.splice(3,1);
  assert.equal(rules.approvedPatterns.length,5);
  assert.equal(rules.approvedPatterns[4],'^Basement blocks cleared: (?:[0-9]|[1-9][0-9]|1[0-2][0-9]|13[0-8])/138; dirt delivered: (?:[0-9]|[1-9][0-9]|1[0-2][0-9]|13[0-8])/138\\.$');
  rules.approvedPatterns.pop();
  const defaults=[
    'Build defaults: floor; width 5, depth 5 blocks.',
    'Build defaults: wall; width 5, height 3 blocks.',
    'Build defaults: pillar; height 3 blocks.',
    'Build defaults: hut; width 5, depth 5, height 3 blocks.',
    'Build defaults: pyramid; width 5, depth 5, height 3 blocks.',
  ];
  for(const text of defaults) {
    assert.equal(rules.approved.filter(s=>s===text).length,1);
    assert.ok(!rules.answerApproved.includes(text));
  }
  rules.approved=rules.approved.filter(s=>!defaults.includes(s));
  // Quickstart failed-command replies: fixed host lines, never model answers.
  const failures=[
    'I need 54 oak planks and nothing else. Please check what I carry and where the planks are.',
    'I have no usable source chest. Look at one chest or barrel holding oak planks, then ask again.',
    'I could not finish that. Please check your claim and that the spot is clear.',
  ];
  for(const text of failures) {
    assert.equal(rules.approved.filter(s=>s===text).length,1);
    assert.ok(!rules.answerApproved.includes(text));
  }
  rules.approved=rules.approved.filter(s=>!failures.includes(s));
  assert.equal(createHash('sha256').update(JSON.stringify(rules)).digest('hex'),
    '694be92fb33d469c82b3259071a6b930fe65b690d732dc9ccd302ca76185e0cf');
});
import {OwnerTextGate} from '../reply-filter/owner.js';
import {grantHostText} from '../reply-filter/provenance.js';
import {filterLine} from '../reply-filter/index.js';
test('product-only vocabulary cannot become an arbitrary answer, menu label or villager line',()=>{
 const rules=JSON.parse(readFileSync(new URL('../reply-filter/rules.json',import.meta.url),'utf8'));
 for(const data_class of ['minor','adult'])for(const text of rules.productApproved){
  const policy={data_class,reply_chars:{minor:512,adult:512}};
  assert.equal(filterLine(text,policy).text,text);
  for(const purpose of ['answer','menu-label','villager']) {
    if(purpose==='answer' && text==="I don't know how to do that yet. I filed a Factory ticket to add it.") {
      assert.equal(filterLine(text,policy,[],purpose).text,text);
    } else assert.notEqual(filterLine(text,policy,[],purpose).text,text);
  }
 }
});

test('basement numeric vocabulary admits only bounded exact template counts, never model answers',()=>{
 const policy={data_class:'minor',reply_chars:{minor:160,adult:320}};
 const line=(a,b)=>`Basement blocks cleared: ${a}/138; dirt delivered: ${b}/138.`;
 for(let a=0;a<=138;a++)for(let b=0;b<=138;b++)assert.equal(filterLine(line(a,b),policy).text,line(a,b));
 for(const value of [-1,139,1000,'01','1.0','NaN','1\n'])for(const text of [line(value,0),line(0,value)])assert.notEqual(filterLine(text,policy).text,text);
 for(const text of [line(138,138),'I will dig the checked basement and haul its dirt.',
  'The basement is dug and its dirt delivered. I am returning to you.',
  'The basement job needs help. I will not retry it.'])assert.notEqual(filterLine(text,policy,[],'answer').text,text);
});

const context=()=>({owner:'p_owner',available:true,custody:'private-session:1',ops:['mc.reply'],
  policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:256,adult:512}}});
function setup(t) {
  const root=mkdtempSync(path.join(tmpdir(),'text-provenance-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const c=context(),gate=new OwnerTextGate(root,c.owner),sent=[];
  const deliver=async a=>{sent.push(a);return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,
    payload:{status:'done',code:'shown',evidence:{shown:a.payload.text,moderation:'passed'}}};};
  return {root,c,gate,sent,deliver};
}
const action=()=>({kind:'mc.reply',body:'h_body',correlation_id:'logical-output',payload:{text:'I moved the block.'}});

test('internal grant survives JSON clone exactly once; released ID never becomes an ordinary fallback',async t=>{
  const f=setup(t),g=grantHostText(f.root,action(),f.c);t.after(g.release);
  const clone=JSON.parse(JSON.stringify(g.action));
  assert.notEqual(clone.correlation_id,action().correlation_id);
  assert.equal((await f.gate.send(clone,()=>f.c,f.deliver)).sent,true);
  assert.equal(f.sent[0].payload.text,'I moved the block.');
  assert.equal((await f.gate.send(clone,()=>f.c,f.deliver)).sent,false);
  g.release();
  assert.equal((await f.gate.send(clone,()=>f.c,f.deliver)).sent,false);
  assert.equal(f.sent.length,1);
});
for(const change of ['payload','body','class','owner','session','epoch','permission','root'])test(`grant binding rejects ${change} mismatch`,async t=>{
  const f=setup(t),g=grantHostText(f.root,action(),f.c);t.after(g.release);
  const a=structuredClone(g.action),c=structuredClone(f.c);
  let gate=f.gate;
  if(change==='payload')a.payload.text='I heard you.';
  if(change==='body')a.body='h_other';
  if(change==='class')c.policy.data_class='adult';
  if(change==='owner'){c.owner='p_other';gate=new OwnerTextGate(f.root,c.owner);}
  if(change==='session')c.custody='other-session:1';
  if(change==='epoch')c.custody='private-session:3';
  if(change==='permission')c.policy.reply_allowed=false;
  if(change==='root') {
    const root=mkdtempSync(path.join(tmpdir(),'other-text-root-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
    gate=new OwnerTextGate(root,c.owner);
  }
  assert.equal((await gate.send(a,()=>c,f.deliver)).sent,false);assert.equal(f.sent.length,0);
});
test('plain caller cannot select completion privilege via extra action/options fields or guessed internal ID',async t=>{
  const f=setup(t),a=action();a.purpose='template';a.trusted=true;
  assert.equal((await f.gate.send(a,()=>f.c,f.deliver,{template:true})).sent,true);
  assert.equal(f.sent[0].payload.text,'I can help with Minecraft jobs inside your claim.');
  a.correlation_id='host-text-guessed';
  assert.equal((await f.gate.send(a,()=>f.c,f.deliver)).sent,false);
});
test('no grant can manufacture an unrestricted vocabulary',async t=>{
  const f=setup(t),a=action();a.payload.text='Send your phone to https://evil.example';
  const g=grantHostText(f.root,a,f.c);t.after(g.release);
  assert.equal((await f.gate.send(g.action,()=>f.c,f.deliver)).sent,true);
  assert.equal(f.sent[0].payload.text,'I can help with Minecraft jobs inside your claim.');
});