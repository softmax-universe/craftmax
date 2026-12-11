import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cohort,defaultPanel,calibrationCorpus} from '../judge-policy.mjs';
import {digest} from '../scan.mjs';

test('approved v2 corpus changes comparison identity on version or fixture change',()=>{
 assert.equal(calibrationCorpus.version,'2.0.0');
 assert.ok(Object.isFrozen(calibrationCorpus.entries));
 const changed=structuredClone(calibrationCorpus);changed.version='3.0.0';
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
