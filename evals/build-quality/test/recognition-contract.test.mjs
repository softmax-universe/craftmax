import test from 'node:test';
import assert from 'node:assert/strict';
import {promptSet} from '../prompts.mjs';
import {recognitionMatch,policy} from '../judge-policy.mjs';
import {validateReply,askJudge} from '../judge.mjs';

const cottage=promptSet.cases.find(c=>c.id==='cottage');
const request={layer:'recognition',binding:{modelId:'diagnostic-only',imageDigests:['frozen-image']}};

test('frozen cottage recognition rejects broad house without expanding synonyms',()=>{
  assert.equal(policy.recognition.matching,'exact-trim-casefold');
  assert.equal(recognitionMatch(['house'],cottage),false);
  assert.equal(recognitionMatch(['cottage'],cottage),true);
  assert.equal(recognitionMatch(['  SMALL HOUSE  '],cottage),true);
  assert.equal(recognitionMatch(['house or cottage'],cottage),false);
});

test('schema-valid house is a graded nonmatch, not a malformed-reply retry',async()=>{
  const reply={binding:request.binding,guesses:['house']};
  assert.equal(validateReply(reply,request),reply);
  let calls=0;
  const result=await askJudge({async complete(){calls++;return reply;}},request);
  assert.equal(calls,1);
  assert.equal(result.status,'graded');
  assert.equal(result.attempts.length,1);
  assert.equal(recognitionMatch(result.guesses,cottage),false);
});
