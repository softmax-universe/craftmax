import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeModels } from '../native-models.mjs';
import { alreadyCleanTranscript } from '../voice-pcm.mjs';
import { conciergeReflex, reflexPlanner, startConciergeFace } from '../concierge-handoff.mjs';

test('OpenAI Slow keeps its model while Fast uses nano; retired Face selection is ignored', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'ptt-models-'));
  t.after(() => rmSync(directory, { recursive:true, force:true }));
  const selected = async env => (await nativeModels({env, directory, createPort:async()=>({})})).snapshot().selected;
  assert.deepEqual(await selected({LLM_MODEL:'gpt-5.4'}), {fast:'gpt-5.4-nano',slow:'gpt-5.4',factory:'gpt-5.4'});
  assert.equal((await selected({LLM_MODEL:'gpt-5.4',FAST_LLM_MODEL:'gpt-5.4-mini',CRAFTMAX_FACE_MODEL:'gpt-5.4'})).fast,'gpt-5.4-mini');
  assert.deepEqual(await selected({OPENROUTER_API_KEY:'router-fixture'}), {fast:'anthropic/claude-haiku-5.5',slow:'openai/gpt-6.2-sol',factory:'openai/gpt-6.2-sol'});
  assert.equal((await selected({LLM_MODEL:'gpt-5.4',CRAFTMAX_SLOW_MODEL:'gpt-5.4-mini'})).factory,'gpt-5.4-mini');
});

test('clean short commands bypass; disfluencies, repeats and repairs do not', () => {
  assert.equal(alreadyCleanTranscript('Follow me.'),true);
  for(const text of ['Um, build another. another house','follow follow','wait here','actually stop','come... here','come—no stop'])
    assert.equal(alreadyCleanTranscript(text),false,text);
});

test('Face reserves acknowledgement synchronously without blocking work', async () => {
  let release, speaking=false;
  const blocked = new Promise(resolve => {release=resolve;});
  const forwarded = {}, decision={face_reply:'On my way.'};
  startConciergeFace({decision,forwarded,ensureProduct:async()=>{},live:()=>true,speak:async()=>{speaking=true;await blocked;},warn:()=>{},timeoutMs:1000});
  assert.equal(forwarded.concierge_reply,'On my way.');
  await new Promise(setImmediate);
  assert.equal(speaking,true);
  // Work is free to run while speak remains unresolved.
  let worked=false; await Promise.resolve().then(()=>{worked=true;});
  assert.equal(worked,true);release();
});

for(const [text,skill] of [['Follow me.','follow'],['Come here.','come']])
test(`${text} uses one grounded skill without a Slow completion`, async () => {
  const reflex=conciergeReflex(text,{route_slow:{mode:'start',intent:text}});
  assert.equal(reflex,skill);
  let slow=0;
  const dispatch=reflexPlanner(reflex,async()=>{slow++;return 'slow';});
  const first=await dispatch({correlation_id:'one',payload:{purpose:'native-minecraft-plan'}});
  assert.equal(first.payload.reply.action.skill,skill === 'follow' ? 'follow_owner' : skill);assert.equal(slow,0);
  const done=await dispatch({payload:{purpose:'native-minecraft-plan',prompt:JSON.stringify({adapter_receipts_json:[JSON.stringify({source:'adapter',result:{status:'done'}})]})}});
  assert.equal(done.payload.reply.disposition,'done');assert.equal(slow,0);
  assert.equal(done.payload.reply.reply, skill === 'follow' ? "I'm following you." : "I'm here.",
    'native completion must have a receipt-backed spoken answer, not only a preamble');
});
test('reflex permanently delegates after a rejected receipt, even if a later query succeeds', async () => {
  let slow=0;
  const dispatch=reflexPlanner('come',async()=>{slow++;return 'slow';});
  const message=receipt=>({payload:{purpose:'native-minecraft-plan',prompt:JSON.stringify({adapter_receipts_json:[JSON.stringify({outcome:receipt})]})}});
  await dispatch({payload:{purpose:'native-minecraft-plan'}});
  assert.equal(await dispatch(message({source:'adapter',result:{status:'rejected'}})),'slow');
  assert.equal(await dispatch(message({source:'adapter',result:{status:'done',code:'ok'}})),'slow');
  assert.equal(slow,2);
});

test('qualified commands and context lookups never use reflex',()=>{
  for(const text of ['follow me then build','come here quietly','stop after building'])
    assert.equal(conciergeReflex(text,{route_slow:{mode:'start'}}),undefined);
  assert.equal(conciergeReflex('Follow me.',{route_slow:{mode:'start'},load_context:{}}),undefined);
});
