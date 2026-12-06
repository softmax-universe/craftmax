import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerSawShown, shownOwnerLine } from '../demo/shown-reply.mjs';

const receipt = shown => ({id:'actual-cli-id',result:{status:'done',code:'shown',evidence:{shown,moderation:'passed'}}});
const fallback = 'I can help with Minecraft jobs inside your claim.';

test('demo observes actual shown receipt, not requested CLI prose', () => {
  const response=receipt(fallback);
  assert.equal(shownOwnerLine(response,'[AI] Pip'),`[AI] Pip: ${fallback}`);
  assert.equal(ownerSawShown([`[AI] Pip: ${fallback}`],response,'[AI] Pip'),true);
  assert.equal(ownerSawShown(['[AI] Pip: Terminal drive verified.'],response,'[AI] Pip'),false);
});

test('demo requires exact helper line, not substrings or a different helper', () => {
  const response=receipt(fallback),line=shownOwnerLine(response,'[AI] Pip');
  for(const wrong of [fallback,`${line} extra`,`prefix ${line}`,`[AI] Other: ${fallback}`]) {
    assert.equal(ownerSawShown([wrong],response,'[AI] Pip'),false);
  }
  assert.equal(ownerSawShown([],response,'[AI] Pip'),false);
});

test('demo only considers owner messages after the CLI action boundary', () => {
  const response=receipt(fallback),lines=[shownOwnerLine(response,'[AI] Pip')],before=lines.length;
  assert.equal(ownerSawShown(lines.slice(before),response,'[AI] Pip'),false);
  lines.push(shownOwnerLine(response,'[AI] Pip'));
  assert.equal(ownerSawShown(lines.slice(before),response,'[AI] Pip'),true);
});

test('demo accepts unchanged shown text too, without a hardcoded fallback oracle', () => {
  const response=receipt('On it.');
  assert.equal(ownerSawShown(['[AI] Pip: On it.'],response,'[AI] Pip'),true);
});

test('demo rejects missing/empty/malformed shown evidence and non-shown results', () => {
  for(const response of [{},receipt(undefined),receipt(''),receipt(42),
    {result:{status:'rejected',code:'shown',evidence:{shown:fallback}}},
    {result:{status:'done',code:'text_suppressed',evidence:{shown:fallback}}}]) {
    assert.throws(()=>ownerSawShown([],response,'[AI] Pip'));
  }
});
