import test from 'node:test';
import assert from 'node:assert/strict';
import {panel} from '../pool-paper-host.mjs';
import {validatePanel,cohort} from '../judge-policy.mjs';
const previous=[{provider:'anthropic',modelId:'claude-sonnet-5-5',role:'primary'},{provider:'openai',modelId:'gpt-6.1-sol',role:'second'}];
test('r37 panel replaces both judges, stays disjoint and starts a new cohort',()=>{
 assert.deepEqual(panel,[{provider:'anthropic',modelId:'claude-sonnet-5',role:'primary'},{provider:'openai',modelId:'gpt-6-astra',role:'second'}]);
 assert.equal(validatePanel(panel,['gpt-6-luna'],[]),panel);
 assert.notEqual(cohort(panel),cohort(previous));
 assert.equal(cohort(previous),'sha256:20536e82deb9eb54355af8cb1da869d80762580be5829443edb298e974f65a9d');
 for(const j of panel)assert.throws(()=>validatePanel(panel,[j.modelId],[]),/colliding/);
});
