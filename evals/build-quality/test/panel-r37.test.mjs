import test from 'node:test';
import assert from 'node:assert/strict';
import {panel} from '../pool-paper-host.mjs';
import {validatePanel,cohort,calibrationCorpus} from '../judge-policy.mjs';
const previous=[{provider:'anthropic',modelId:'claude-sonnet-5-5',role:'primary'},{provider:'openai',modelId:'gpt-6.1-sol',role:'second'}];
test('r37 panel replaces both judges, stays disjoint and starts a new cohort',()=>{
 assert.deepEqual(panel,[{provider:'anthropic',modelId:'claude-sonnet-5',role:'primary'},{provider:'openai',modelId:'gpt-6-astra',role:'second'}]);
 assert.equal(validatePanel(panel,['gpt-6-luna'],[]),panel);
 assert.notEqual(cohort(panel),cohort(previous));
 // The old panel's v4 digest is historical, not its identity under the v5 corpus.
 assert.equal(calibrationCorpus.version,'5.0.0');
 assert.notEqual(cohort(previous),'sha256:20536e82deb9eb54355af8cb1da869d80762580be5829443edb298e974f65a9d');
 assert.equal(cohort(previous),'sha256:ece60e0afd25d8516f8002cc995d46165b30ab50a6752e65db852a0ecb3d7f76');
 for(const j of panel)assert.throws(()=>validatePanel(panel,[j.modelId],[]),/colliding/);
});
