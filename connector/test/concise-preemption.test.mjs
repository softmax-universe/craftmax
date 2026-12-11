// Authored synthetic examples enforce the reply contract, not live model accuracy.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {preemptionRequest} from './preemption-recording.mjs';
import {recordingKey} from '../../minds/model-port/index.js';

test('current-prompt authored cancellation acknowledgements are one pithy sentence',()=>{
  for(const scenario of ['stop','come here','Come join me right here']) {
    const request=preemptionRequest(scenario);
    const row=JSON.parse(readFileSync(new URL(`./recordings/owner-preemption/${recordingKey(request)}.json`,import.meta.url)));
    assert.deepEqual(row.request,request);
    assert.equal(row.provenance,'authored synthetic tool reply; not live model accuracy');
    const messages=row.reply.steps.filter(step=>step.tool==='send_message');
    assert.equal(messages.length,1);
    const text=messages[0].args.content;
    assert.equal(text.split(/[.!?]+/).filter(part=>part.trim()).length,1);
    const words=text.trim().split(/\s+/).length;
    assert.ok(words>=10 && words<=25);
    assert.doesNotMatch(text,/\b(?:current_goal|standalone_clear|h_fixture)\b/);
  }
});
