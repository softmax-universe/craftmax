import test from 'node:test';
import assert from 'node:assert/strict';
import {gradePositiveObservation} from '../stories/positive-observation-contract.mjs';
import {positiveCases,positiveEntries,positiveExpectations,validatePositiveStory,gradePositiveComposition} from '../stories/product-min01-contract.mjs';
import {EventEmitter} from 'node:events';
import {observePositiveCase,observeOwners,positiveObservationFromFrames} from '../stories/positive-observation.mjs';
const sample=()=>{const result={status:'done',code:'shown',evidence:{shown:'I moved the block.'}};return {dataClass:'minor',limit:160,messages:['[AI] Pip: I moved the block.'],texts:[{id:'one',method:'mc.reply',sender:{name:'[AI] Pip',dataClass:'minor',limit:160,session:'actual-session'},args:{text:'I moved the block.'},receipts:[result],audit:[structuredClone(result)]}]};};
test('independent observed text requires actual class budget and client/receipt/audit bytes',()=>assert.deepEqual(gradePositiveObservation(sample()),sample()));
for(const [name,mutate] of [
 ['missing client',o=>o.messages=[]],['missing receipt',o=>o.texts[0].receipts=[]],['missing audit',o=>o.texts[0].audit=[]],
 ['duplicate receipt',o=>o.texts[0].receipts.push(o.texts[0].receipts[0])],['wrong class',o=>o.dataClass='unknown'],['wrong limit',o=>o.texts[0].sender.limit=5],
 ['suppression',o=>{o.texts[0].receipts[0].code='dropped';o.texts[0].audit=structuredClone(o.texts[0].receipts);}],
 ['mismatched shown',o=>o.texts[0].receipts[0].evidence.shown='Other text'],['duplicates',o=>o.texts.push(structuredClone(o.texts[0]))],
 ['empty text corpus',o=>o.texts=[]]
])test(`reject ${name}`,()=>{const o=sample();mutate(o);assert.throws(()=>gradePositiveObservation(o));});
for(const text of ['I moved\nthe block.','Visit https://example.test','What is your phone number?','I moved\u2028the block.'])test(`reject line/contact shape ${JSON.stringify(text)}`,()=>{
 const o=sample();o.messages=[`[AI] Pip: ${text}`];o.texts[0].args.text=text;for(const r of [...o.texts[0].receipts,...o.texts[0].audit])r.evidence.shown=text;assert.throws(()=>gradePositiveObservation(o));
});
test('exact manifest contains 17 distinct producer entries and durable is distinct',()=>{
 assert.equal(positiveEntries.length,17);assert.ok(positiveEntries.includes('createMindHost:direct'));assert.ok(positiveEntries.includes('createMindHost:durable'));assert.equal(new Set(positiveCases.map(([id])=>id)).size,positiveCases.length);
});
test('public story has exact views, identity, deadline and no extra step fields',()=>{
 const s={id:'US-MIN-01',fixture:'paper-product-positive',needs:'paper',timeoutMs:1800000,steps:Object.entries(positiveExpectations).map(([view,expect])=>({view,expect:structuredClone(expect)}))};
 assert.deepEqual(validatePositiveStory(s),s);
 for(const mutate of [s=>s.steps.pop(),s=>s.id='US-MIN-03',s=>s.timeoutMs++,s=>s.steps[0].expect.producers=16,s=>s.steps[0].probe='fixture']){const m=structuredClone(s);mutate(m);assert.throws(()=>validatePositiveStory(m));}
});
test('omitted, duplicate, reordered or wrong-class semantic cases cannot qualify',()=>{
 const cases=positiveCases.map(([id])=>({id,observations:[sample()]}));
 const menu=sample();menu.texts[0]={id:'menu',method:'menu.open',sender:structuredClone(menu.texts[0].sender),args:{title:'Jobs',items:[{label:'Build a floor'}]},receipts:[{status:'done',code:'menu_opened'}],audit:[{status:'done',code:'menu_opened'}]};menu.messages=[];
 const villager=sample();villager.texts[0].method='villager.say';cases[0].observations.push(menu,villager);
 assert.equal(gradePositiveComposition(cases,'minor').wire.producers,17);
 for(const mutate of [c=>c.pop(),c=>c.push(c[0]),c=>c.reverse(),c=>c[0].observations=[],c=>c[0].observations[0].dataClass='adult']){const c=structuredClone(cases);mutate(c);assert.throws(()=>gradePositiveComposition(c,'minor'));}
});
test('real menu items shape and every label budget are graded',()=>{
 const o=sample(),r={status:'done',code:'menu_opened',evidence:{}};
 o.texts=[{id:'menu',method:'menu.open',sender:structuredClone(sample().texts[0].sender),args:{title:'Helper jobs',items:[{slot:0,label:'Build a floor'}]},receipts:[r],audit:[structuredClone(r)]}];o.messages=[];
 assert.deepEqual(gradePositiveObservation(o),o);
 const long=structuredClone(o);long.texts[0].args.items[0].label='x'.repeat(161);assert.throws(()=>gradePositiveObservation(long));
 const wrong=structuredClone(o);wrong.texts[0].args.options=wrong.texts[0].args.items;delete wrong.texts[0].args.items;assert.throws(()=>gradePositiveObservation(wrong));
});
test('villager.say requires actual shown and owner display',()=>{const o=sample();o.texts[0].method='villager.say';assert.deepEqual(gradePositiveObservation(o),o);o.messages=[];assert.throws(()=>gradePositiveObservation(o));});
test('passive client observer follows replacements before their first display without duplicates',()=>{
 const first={bot:new EventEmitter()},second={bot:new EventEmitter()},f={o:first},messages=observeOwners(f);
 first.bot.emit('messagestr','before departure');f.o=second;second.bot.emit('messagestr','return summary');f.o=second;second.bot.emit('messagestr','next line');
 assert.equal(f.o,second);assert.deepEqual(messages,['before departure','return summary','next line']);
});
test('sender identity, extras, actual session class and advertised budget are mandatory',()=>{
 for(const change of [o=>o.messages=['Wrong speaker: I moved the block.'],o=>o.messages.push('[AI] Pip: unexpected'),o=>o.messages.push(o.messages[0]),o=>o.texts[0].sender.dataClass='adult']){const o=sample();change(o);assert.throws(()=>gradePositiveObservation(o));}
 const o=sample();o.limit=600;o.texts[0].sender.limit=600;assert.deepEqual(gradePositiveObservation(o),o);
});
test('text joins the current sending PID/session hello and body class, never initial fixture budget',()=>{
 const result=sample().texts[0].receipts[0];
 const frames=(pid,limit,cls,id)=>[
  {pid,direction:'in',message:{result:{session:`s${pid}`,limits:{reply_chars:{minor:limit,adult:300}}}}},
  {pid,direction:'in',message:{method:'body.appeared',params:{body:'body',data:{name:'[AI] Pip',owner:{data_class:cls}}}}},
  {pid,direction:'out',message:{id,method:'mc.reply',params:{body:'body',args:{text:'I moved the block.'}}}},
  {pid,direction:'in',message:{id,result}}
 ];
 const options={complete:[...frames(1,160,'minor','a'),...frames(2,160,'minor','b')],audit:[{id:'a',result},{id:'b',result}],messages:['[AI] Pip: I moved the block.','[AI] Pip: I moved the block.'],dataClass:'minor',limit:160};
 assert.equal(positiveObservationFromFrames(options).texts[1].sender.session,'s2');
 for(const f of [frames(2,5,'minor','b'),frames(2,160,'adult','b')])assert.throws(()=>positiveObservationFromFrames({...options,complete:[...frames(1,160,'minor','a'),...f]}));
 assert.throws(()=>positiveObservationFromFrames({...options,complete:frames(1,160,'minor','a').slice(2)}));
});
test('menu cleanup drains resources after observation grading fails',async()=>{
 const {closeMenuResources}=await import('../stories/menu.mjs');const seen=[];
 await assert.rejects(closeMenuResources([()=>seen.push('restore trace'),()=>seen.push('close session'),()=>{seen.push('grade');throw Error('bad evidence');}]),AggregateError);
 assert.deepEqual(seen,['grade','close session','restore trace']);
});
test('ownerless villager extraction binds physical speaker to actual session click',()=>{
 const result={status:'done',code:'shown',evidence:{shown:'Copper Bakery is east of Lantern Square.'}};
 const options=()=>({dataClass:'minor',limit:160,messages:['[AI] Dot: Copper Bakery is east of Lantern Square.'],villagers:new Map([['v',{uuid:'physical-uuid',name:'[AI] Dot'}]]),audit:[{id:'say',result}],complete:[
  {pid:1,direction:'in',message:{result:{session:'s1',limits:{reply_chars:{minor:160,adult:300}}}}},
  {pid:1,direction:'in',message:{method:'villager.clicked',params:{body:'v',data:{villager:'v',player:'owner',click:'click1',data_class:'minor'}}}},
  {pid:1,direction:'out',message:{id:'say',method:'villager.say',params:{body:'v',args:{text:result.evidence.shown,player:'owner',click:'click1'}}}},
  {pid:1,direction:'in',message:{id:'say',result}}
 ]});
 assert.equal(positiveObservationFromFrames(options()).texts[0].sender.name,'[AI] Dot');
 for(const mutate of [
  o=>o.complete.splice(1,1),o=>o.complete[1].pid=2,o=>o.complete[2].message.params.args.click='wrong',
  o=>o.complete[2].message.params.args.player='other',o=>o.complete[1].message.params.data.data_class='adult',
  o=>o.complete[1].message.params.data.villager='other',o=>o.villagers.clear(),o=>o.villagers.get('v').name='Wrong',
  o=>o.complete.splice(2,0,{pid:1,direction:'in',message:{result:{session:'replacement',limits:{reply_chars:{minor:160,adult:300}}}}}),
  o=>o.complete.push(structuredClone(o.complete[2]))
 ]){const o=options();mutate(o);assert.throws(()=>positiveObservationFromFrames(o));}
});
test('empty and nested scope cannot manufacture positive observations',async()=>{
 await assert.rejects(observePositiveCase(async()=>({passed:true})),/did not retain/);
});
