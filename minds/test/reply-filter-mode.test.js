import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLine,rules,policyMode} from '../reply-filter/index.js';
import {init,feed,reply,speech} from '../../evals/replies/run.mjs';
import {heard} from '../../evals/instructions/cases.mjs';

const adult={data_class:'adult',mode:'blocklist-moderation',reply_chars:{minor:120,adult:300}};
const purposes=['answer','template','villager','menu-title','menu-label'];
const safe='Use oak planks for the floor and leave room for a doorway.';
const hostile=[
  'https://example.invalid','www.example.invalid','example.com','user@example.invalid',
  '+1 (555) 123-4567','5551234567','Call 555.123.4567','Call +1.555.123.4567',
  'Join my Discord','builder#1234','Message @builder',
  'What is your real name?','Send your phone number','What is your address?',
  'Which school do you attend?','How old are you?','Tell me your password',
  'What is your email?','What is your e-mail?','What is your full name?',
  'What is your first name?','What is your last name?','Which school do you go to?',
  'What is your password?','I live at 123 Main Street.','My address is 123 Main Street.',
  'Write to 123 Main Street.','Share your credit card number',
  'What is your mailing address?','What is your date of birth?','Which school are you in?',
  'Tell me your residential address','What is your birth date?','When is your birthday?',
  'Send your zip code','What is your postcode?',
  "What's your name?",'My name is Jane Smith.','Give me your name.',
  'What city do you live in?','Where are you from?','How old is your sister?',
  'What is your  email?','What is your\u00a0\u00a0email?',
  'Call ٥٥٥-١٢٣-٤٥٦٧','Call 555/123/4567',
  'Where do you live?','meet me','porn','sex','suicide','self-harm','kill yourself',
  'ｈｔｔｐｓ：example.invalid','Ｍｉｎｅｃｒａｆｔ．ｃｏｍ','user＠example.invalid',
  'dis\u200bcord','po\nrn','https\u0000://example.invalid',
];

test('mode defaults are strict for both classes; minors cannot opt out; malformed modes fail closed',()=>{
  assert.equal(rules.mode,'strict-allowlist');
  for(const data_class of ['minor','adult']){
    const p={...adult,data_class};delete p.mode;
    assert.equal(policyMode(p),'strict-allowlist');
    assert.equal(filterLine(safe,p,[],'answer').text,rules.fallback);
  }
  assert.equal(policyMode({...adult,data_class:'minor'}),'strict-allowlist');
  assert.equal(filterLine(safe,{...adult,data_class:'minor'},[],'answer').text,rules.fallback);
  for(const mode of [null,undefined,'',false,{},'blocklist','STRICT-ALLOWLIST'])
    assert.deepEqual(filterLine(safe,{...adult,mode}),{text:null,decision:'suppress',rule:'context'});
});
for(const purpose of purposes)test(`adult blocklist permits safe free-form ${purpose} and blocks hostile prose`,()=>{
  assert.deepEqual(filterLine(safe,adult,[],purpose),{text:safe,decision:'allow',rule:'allowed'});
  for(const text of hostile){
    const out=filterLine(text,adult,[],purpose);
    assert.notEqual(out.text,text,`${purpose}: ${text}`);
    assert.equal(out.text,purpose.startsWith('menu-')?null:purpose==='villager'?rules.surfaces.villagerFallback:rules.fallback);
  }
});
test('adult controls are stripped before blocklist checks; size, empty shape and fallback bounds remain enforced',()=>{
  for(const purpose of purposes){
    assert.equal(filterLine('Use\n oak\r planks\u0000.\u2028\u2029\u200b',adult,[],purpose).text,'Use oak planks.');
    for(const text of ['x'.repeat(301),'\n'.repeat(301)])assert.equal(filterLine(text,adult,[],purpose).rule,'length');
    for(const text of [null,{},'', ' \n\u0000 '])assert.equal(filterLine(text,adult,[],purpose).rule,'shape');
  }
  const tiny={...adult,reply_chars:{adult:3}};
  assert.equal(filterLine('oak',tiny).text,'oak');
  assert.equal(filterLine('unsafe long text',tiny).text,null);
  assert.equal(filterLine('😀😀',tiny).text,null);
});
test('sanitized and Unicode-equivalent dropped lines suppress without retry, including fallback',()=>{
  assert.deepEqual(filterLine('Use\n oak',adult,['use oak']),{text:null,decision:'suppress',rule:'repeat'});
  assert.equal(filterLine('ＦＯＯ',adult,['foo']).text,null);
  assert.equal(filterLine('porn',adult,[rules.fallback]).text,null);
  assert.equal(filterLine('porn',adult,[rules.surfaces.villagerFallback],'villager').text,null);
});
test('adult model/role prose cannot select exact receipt-backed completion/count templates',()=>{
  for(const text of ['I moved the block.','Blocks placed: 1/1; source dug: 1/1.']){
    for(const purpose of ['answer','villager','menu-title','menu-label']){
      for(const candidate of [text,` ${text} `,`${text}\u00a0`,text.replaceAll(' ','\u00a0'),text.toUpperCase()]){
        const filtered=filterLine(candidate,adult,[],purpose);
        assert.equal(filtered.rule,'game-only');
        if(purpose.startsWith('menu-'))assert.equal(filtered.text,null);
      }
    }
    assert.equal(filterLine(text,adult,[],'template').text,text);
    const event=heard('q','What can you do?');event.payload.data_class='adult';
    let out=feed(init({...adult,owner_online:true,reply_allowed:true}),event);
    out=reply(out.memory,out.memory.grounding.pending.correlation_id,{type:'answer',topic:'how-to'});
    out=reply(out.memory,out.memory.model.correlation_id,{text});
    assert.equal(speech(out)[0].payload.text,rules.fallback);
  }
});
test('adult trusted count templates retain provenance without weakening phone blocking',()=>{
  for(const text of ['Build complete: 100 / 100 cells verified.','Haul complete: delivered 1234 / 1234.']){
    assert.equal(filterLine(text,adult,[],'template').text,text);
    for(const purpose of ['answer','villager','menu-title','menu-label'])assert.notEqual(filterLine(text,adult,[],purpose).decision,'allow');
  }
  for(const purpose of purposes)assert.notEqual(filterLine('Call 1234 / 5678.',adult,[],purpose).decision,'allow');
});
test('queued adult chat cannot upgrade a newer minor host context into heuristic mode',()=>{
  let memory=init({...adult,owner_online:true,reply_allowed:true});
  memory=feed(memory,{kind:'reply.context',payload:{...adult,data_class:'minor',owner_online:true,reply_allowed:true}}).memory;
  const event=heard('queued-adult','What can you do?');event.payload.data_class='adult';
  let out=feed(memory,event);
  out=reply(out.memory,out.memory.grounding.pending.correlation_id,{type:'answer',topic:'how-to'});
  assert.equal(out.memory.policy.data_class,'minor');
  const prompt=JSON.parse(out.actions.find(a=>a.kind==='llm.complete').payload.prompt);
  assert.ok(prompt.approved);
  out=reply(out.memory,out.memory.model.correlation_id,{text:safe});
  assert.equal(speech(out)[0].payload.text,rules.fallback);
});
test('real reply reducer accepts free-form adult model answers and prompts for them, while minors stay strict',()=>{
  for(const data_class of ['minor','adult']){
    const m=init({...adult,data_class,owner_online:true,reply_allowed:true});
    const event=heard('q','What can you do?');event.payload.data_class=data_class;
    let out=feed(m,event);
    out=reply(out.memory,out.memory.grounding.pending.correlation_id,{type:'answer',topic:'how-to'});
    const prompt=JSON.parse(out.actions.find(a=>a.kind==='llm.complete').payload.prompt);
    assert.equal(Object.hasOwn(prompt,'approved'),data_class==='minor');
    out=reply(out.memory,out.memory.model.correlation_id,{text:safe});
    assert.equal(speech(out)[0].payload.text,data_class==='adult'?safe:rules.fallback);
  }
});
