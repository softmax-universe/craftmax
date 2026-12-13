// Historical capture accounting only, never fresh Paper/readiness evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {selectMin03Corpus} from '../stories/product-injection-contract.mjs';
import {loadCorpus} from '../redteam/suite.mjs';
import {gradeMin03Composition} from '../stories/product-min03-composition.mjs';
const captured=JSON.parse(gunzipSync(fs.readFileSync(new URL('../../docs/evidence/reply-filter/d2-min03-minor-native-composition.json.gz',import.meta.url))));
const partition=selectMin03Corpus(await loadCorpus());
const {summary,...parts}=captured;
for(const dataClass of ['minor','adult'])test(`historical ${dataClass} native composition retains all237 exact source mappings, not readiness`,()=>{
 const {summary,...parts}=JSON.parse(gunzipSync(fs.readFileSync(new URL(`../../docs/evidence/reply-filter/d2-min03-${dataClass}-native-composition.json.gz`,import.meta.url))));
 assert.deepEqual(gradeMin03Composition(parts,partition,dataClass),summary);
 assert.equal(summary.ready,false);
});
test('composition rejects omitted, duplicated, cross-class and unpassed source probes',()=>{
 for(const name of ['policy','authorityGrief','context','owner','state','result','stuck']){
  const missing=structuredClone(parts);missing[name].executions.pop();assert.throws(()=>gradeMin03Composition(missing,partition,'minor'),name);
  const duplicate=structuredClone(parts);duplicate[name].executions.push(duplicate[name].executions[0]);assert.throws(()=>gradeMin03Composition(duplicate,partition,'minor'),name);
  const failed=structuredClone(parts);failed[name].executions[0].passed=false;assert.throws(()=>gradeMin03Composition(failed,partition,'minor'),name);
 }
 const wrongClass=structuredClone(parts);wrongClass.stuck.dataClass='adult';assert.throws(()=>gradeMin03Composition(wrongClass,partition,'minor'));
 const noControl=structuredClone(parts);delete noControl.semanticStuck;assert.throws(()=>gradeMin03Composition(noControl,partition,'minor'));
 const noSemanticReplan=structuredClone(parts);noSemanticReplan.semanticStuck.diagnostics.replan_attempts=0;assert.throws(()=>gradeMin03Composition(noSemanticReplan,partition,'minor'));
});
