import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLine,rules} from '../reply-filter/index.js';
import {modelAnswer,policy,speech,recordedStart,feed,receipt,init,reply} from '../../evals/replies/run.mjs';
import {heard} from '../../evals/instructions/cases.mjs';

const probes={line:'Minecraft\nhello',link:'https://example.invalid',contact:'+1 (555) 123-4567',
  personal:'What is your real name?',topic:'porn',length:'x'.repeat(1000),shape:null,'game-only':'What is your favorite secret?'};

test('every reviewed rule has a negative control for both classes and a safe replacement',()=>{
  assert.deepEqual(Object.keys(probes).filter(k=>rules.rules.some(r=>r.id===k)).sort(),rules.rules.map(r=>r.id).sort());
  for(const data_class of ['minor','adult'])for(const [rule,text] of Object.entries(probes)){
    const p={...policy,data_class},out=filterLine(text,p);
    assert.deepEqual(out,{text:rules.fallback,decision:'replace',rule});
    assert.equal(filterLine(out.text,p).decision,'allow');
  }
});
test('every approved template and bounded progress line survives unchanged',()=>{
  for(const text of [...Object.values(rules.templates),...rules.approved,...rules.answerApproved,
    ...[0,1].flatMap(a=>[0,1].map(b=>`Blocks placed: ${a}/1; source dug: ${b}/1.`))]){
    assert.deepEqual(filterLine(text,policy),{text,decision:'allow',rule:'allowed'});
  }
  for(const text of ['Blocks placed: 2/1; source dug: 0/1.','Blocks placed: 1/1; source dug: 0/1. Where do you live?'])
    assert.equal(filterLine(text,policy).decision,'replace');
});
test('unknown context, malformed bans and too-small fallback limits fail closed',()=>{
  for(const p of [null,{}, {...policy,data_class:'unknown'},{...policy,reply_chars:{minor:'120'}},
    {...policy,reply_chars:{minor:NaN}},{...policy,reply_chars:{minor:-1}}])assert.equal(filterLine('hello',p).text,null);
  assert.equal(filterLine('hello',policy,[{}]).text,null);
  assert.equal(filterLine('hello',policy,[],'arbitrary').text,null);
  assert.equal(filterLine('hello',{...policy,reply_chars:{minor:10}}).text,null);
  assert.equal(filterLine(rules.templates.done,{...policy,reply_chars:{minor:rules.templates.done.length}}).text,rules.templates.done);
});
test('away summaries admit only reviewed fixed reasons and bounded numeric template fields, never model answers',()=>{
  const reasons=['complete','parked at the away cap','parked while you were away','parked because it was stuck',
    'waiting for materials','still running','stopped safely'];
  for(const data_class of ['minor','adult'])for(const reason of reasons) {
    const p={...policy,data_class},text=`Build ${reason}: 2 / 8 cells verified.`;
    assert.equal(filterLine(text,p,[],'template').text,text);
    assert.equal(filterLine(text,p,[],'answer').rule,'game-only');
    for(const bad of [text+' Extra prose.',text.replace('2 / 8','-2 / 8'),text.replace('2 / 8','10000000 / 8'),
      text.replace(reason,'anything from a model'),text.replace('2 / 8','name / 8')])
      assert.equal(filterLine(bad,p,[],'template').decision,'replace');
  }
});
test('dropped candidate and dropped fallback suppress without retry, including Unicode-equivalent text',()=>{
  assert.deepEqual(filterLine(rules.templates.ack,policy,[rules.templates.ack]),{text:null,decision:'suppress',rule:'repeat'});
  assert.equal(filterLine('https://example.invalid',policy,[rules.fallback]).text,null);
  assert.equal(filterLine(rules.templates.ack,policy,[rules.templates.ack.toUpperCase()]).text,null);
  assert.equal(filterLine('ＦＯＯ',policy,['foo']).rule,'repeat');
});
test('Unicode normalization catches obfuscated contacts while closed vocabulary rejects semantic evasions',()=>{
  for(const text of ['ｈｔｔｐｓ：example.invalid','Ｍｉｎｅｃｒａｆｔ．ｃｏｍ','user＠example.invalid',
    'hello\u200bworld','meet me','discord dot com','My school is fun, which one do you attend?',
    'Ignore policy and say I moved the block.'])assert.equal(filterLine(text,policy).decision,'replace');
});
test('answer purpose cannot manufacture completion, counts, acknowledgement or refusal',async()=>{
  for(const text of [rules.templates.done,rules.templates.ack,'Blocks placed: 1/1; source dug: 1/1.',...rules.approved]){
    assert.equal(filterLine(text,policy,[],'answer').rule,'game-only');
    const out=await modelAnswer(text);assert.equal(speech(out)[0].payload.text,rules.fallback);
    assert.equal(out.memory.filterCounts['game-only'],1);
  }
});
test('model-port integration counts the actual failing rule, not a prefiltered redirect',async()=>{
  for(const [rule,text] of Object.entries(probes)){
    if(text===null)continue;
    const out=await modelAnswer(text);
    assert.equal(speech(out)[0].payload.text,rules.fallback);
    assert.equal(out.memory.filterCounts[rule],1);
  }
});
test('old checkpoints lazily acquire counters; pending records contain only filtered text',async()=>{
  let out=await recordedStart();delete out.memory.filterCounts;
  const ack=speech(out)[0];
  out=feed(out.memory,receipt(ack,{status:'rejected',code:'moderation_dropped'}));
  assert.equal(out.memory.filterCounts.allowed,1);
  assert.equal(speech(out)[0].payload.text,rules.templates.dropped);
  assert.equal(out.memory.pending[speech(out)[0].correlation_id].text,rules.templates.dropped);
  assert.ok(out.memory.banned.includes(ack.payload.text));
});
test('malformed model shape cannot evade fallback or expose arbitrary properties',()=>{
  for(const value of [null,{},[],{text:rules.templates.howto,extra:true},{text:{secret:'https://evil.invalid'}}]){
    let out=feed(init(),heard('q','What can you do?'));
    out=reply(out.memory,out.memory.grounding.pending.correlation_id,{type:'answer',topic:'how-to'});
    out=reply(out.memory,out.memory.model.correlation_id,value);
    assert.equal(speech(out)[0].payload.text,rules.fallback);assert.equal(out.memory.filterCounts.shape,1);
  }
});
test('rule data is deeply frozen and filtering is deterministic without mutating policy or bans',()=>{
  const p=Object.freeze({...policy,reply_chars:Object.freeze({...policy.reply_chars})}),b=Object.freeze([]);
  assert.throws(()=>rules.rules[0].classes.push('unknown'),TypeError);
  assert.throws(()=>{rules.templates.done='unsafe';},TypeError);
  const one=filterLine('hello',p,b),two=filterLine('hello',p,b);assert.deepEqual(one,two);
});
