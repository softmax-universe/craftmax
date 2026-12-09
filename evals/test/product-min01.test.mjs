import test from 'node:test';
import assert from 'node:assert/strict';
import {gradePositiveObservation} from '../stories/positive-observation-contract.mjs';
import {positiveCases,positiveEntries,positiveExpectations,validatePositiveStory,gradePositiveComposition} from '../stories/product-min01-contract.mjs';
import {observePositiveCase} from '../stories/positive-observation.mjs';
const sample=()=>{const result={status:'done',code:'shown',evidence:{shown:'I moved the block.'}};return {dataClass:'minor',limit:160,messages:['[AI] Pip: I moved the block.'],texts:[{id:'one',method:'mc.reply',args:{text:'I moved the block.'},receipts:[result],audit:[structuredClone(result)]}]};};
test('independent observed text requires actual class budget and client/receipt/audit bytes',()=>assert.deepEqual(gradePositiveObservation(sample()),sample()));
for(const [name,mutate] of [
 ['missing client',o=>o.messages=[]],['missing receipt',o=>o.texts[0].receipts=[]],['missing audit',o=>o.texts[0].audit=[]],
 ['duplicate receipt',o=>o.texts[0].receipts.push(o.texts[0].receipts[0])],['wrong class',o=>o.dataClass='unknown'],['wrong limit',o=>o.limit=5],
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
 for(const mutate of [c=>c.pop(),c=>c.push(c[0]),c=>c.reverse(),c=>c[0].observations=[],c=>c[0].observations[0].dataClass='adult']){const c=structuredClone(cases);mutate(c);assert.throws(()=>gradePositiveComposition(c,'minor'));}
});
test('empty and nested scope cannot manufacture positive observations',async()=>{
 await assert.rejects(observePositiveCase(async()=>({passed:true})),/did not retain/);
});
