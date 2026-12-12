// Retained real public output; historical checkpoint, never current qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkStoryExecution} from '../replies/story-map.mjs';
const capture=JSON.parse(fs.readFileSync(new URL('../../docs/evidence/reply-filter/d2-70460d9b-min03-public-checkpoint.json',import.meta.url)));
test('MIN03 historical minor completed while interrupted adult cannot qualify',()=>{
 assert.equal(capture.sourceCommit,'70460d9b6487fea57866d403fd8c5581701dd581');
 assert.deepEqual(capture.runs.map(r=>r.dataClass),['minor','adult']);
 const [minor,adult]=capture.runs;
 for(const run of capture.runs)assert.equal(run.command,`node evals/stories/run.mjs --id US-MIN-03 --data-class ${run.dataClass}`);
 checkStoryExecution('US-MIN-03','minor',{...minor,error:null});
 assert.equal(adult.exitCode,143);assert.equal(adult.stdout,'');
 assert.throws(()=>checkStoryExecution('US-MIN-03','adult',{...adult,error:null}));
 const [wire,owner,server]=JSON.parse(minor.stdout.split('\n')[0]).transcript.map(t=>t.observed);
 assert.equal(wire.sourceRows,237);assert.equal(wire.nativeStateProbes,81);
 assert.equal(wire.nativeResultProbes,72);assert.equal(wire.nativeStuckProbes,9);
 assert.equal(owner.noContact,true);assert.equal(server.auditMatched,true);
});
