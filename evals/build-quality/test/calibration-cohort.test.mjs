import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cohort,defaultPanel,calibrationCorpus,policy,recognitionMatch} from '../judge-policy.mjs';
import {BUILD_PALETTE} from '../../../minds/core/build-palette.js';
import {makeRequest} from '../judge.mjs';
import {captureScan} from '../capture.mjs';
import {digest} from '../scan.mjs';

test('v3 uses supported authored materials and preserves strict blind recognition/cutoffs',()=>{
 for(const entry of calibrationCorpus.entries.filter(e=>e.id.startsWith('reference-'))){
  const f=JSON.parse(readFileSync(new URL(`../calibration/${entry.file}`,import.meta.url)));
  for(const cell of f.expected)assert.ok(Object.hasOwn(BUILD_PALETTE,cell.block),`${entry.id}: ${cell.block}`);
 }
 assert.deepEqual(policy.rubric.cutoffs,Object.fromEntries(['recognizability','proportions','consistency','detail','materials','appeal'].map(d=>[d,3])));
 assert.equal(policy.recognition.protocol,'blind-common-nouns-v2');
 const f=JSON.parse(readFileSync(new URL('../calibration/reference-arch.json',import.meta.url)));
 const r=makeRequest('recognition',defaultPanel[0],[captureScan(f.after,f.region)]);
 assert.match(r.prompt.instruction,/common object or category nouns/);
 assert.equal(r.binding.policyDigest,digest(policy));
 assert.equal(Object.hasOwn(r.prompt,'request'),false);
 assert.equal(recognitionMatch(['stone arch'],{label:'arch',synonyms:['archway']}),false);
 assert.equal(recognitionMatch(['arch'],{label:'arch',synonyms:['archway']}),true);
});

test('v6 arch encodes visible material contrast without changing geometry or cutoffs',()=>{
 const f=JSON.parse(readFileSync(new URL('../calibration/reference-arch.json',import.meta.url)));
 const blocks=new Set(f.expected.map(c=>c.block));
 assert.deepEqual([...blocks].sort(),['minecraft:bricks','minecraft:sandstone']);
 const colors=[...blocks].map(b=>BUILD_PALETTE[b]);
 assert.ok(Math.hypot(...colors[0].map((v,i)=>v-colors[1][i]))>100);
 for(const c of f.expected){
  const mirror=f.expected.find(m=>m.x===11-c.x&&m.y===c.y&&m.z===c.z);
  assert.equal(mirror?.block,c.block);
 }
 assert.equal(f.expected.length,90);
});

test('approved corpus changes comparison identity on version or fixture change',()=>{
 assert.equal(calibrationCorpus.version,'6.0.0');
 assert.ok(Object.isFrozen(calibrationCorpus.entries));
 const changed=structuredClone(calibrationCorpus);changed.version='7.0.0';
 assert.notEqual(cohort(defaultPanel),cohort(defaultPanel,changed));
 changed.version=calibrationCorpus.version;changed.entries[0].fixtureDigest=digest('other scan');
 assert.notEqual(cohort(defaultPanel),cohort(defaultPanel,changed));
 const manifest=JSON.parse(readFileSync(new URL('../calibration/judge-manifest.json',import.meta.url)));
 assert.equal(manifest.version,calibrationCorpus.version);
 assert.equal(manifest.corpusDigest,digest(calibrationCorpus),'judge manifest must bind the frozen corpus');
 for(const entry of calibrationCorpus.entries){
  const fixture=JSON.parse(readFileSync(new URL(`../calibration/${entry.file}`,import.meta.url)));
  assert.equal(digest(fixture),entry.fixtureDigest,entry.id);
 }
});
