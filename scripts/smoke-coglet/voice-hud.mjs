import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { until } from './stack.mjs';

export const subtitle = '🎙️ [->Pip] Destroy this tree.';
export function assertNoHudErrors(trace) {
  // Scan the whole trace: sidecar errors need not have action status/IDs.
  assert.doesNotMatch(JSON.stringify(trace), /HUD sync failed/i, 'RCON HUD transport must have zero errors');
}
export async function voiceHudSmoke(stack, timeoutMs = 5000) {
  // Final subtitles expire after two seconds. Wait for the previous send/clear
  // to settle so repeated smoke scenarios cannot reuse or deduplicate a label.
  await until(async () => (await stack.overview()).status.hud === '', 'idle HUD before subtitle', timeoutMs);
  const before = await stack.get('/api/trace');
  assertNoHudErrors(before);
  const cursor = Math.max(0, ...before.entries.map(entry => entry.seq));
  const turn = `smoke-${randomUUID()}`;
  const response = await stack.post('/api/voice/hud', { state: 'final', turn, text: 'Destroy this tree.' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data?.accepted, true);
  // hud.update is emitted only after helper hud returns successfully over RCON,
  // unlike voice.mirror, which merely acknowledges HTTP receipt.
  await until(async () => {
    const trace = await stack.get('/api/trace');
    assertNoHudErrors(trace);
    return trace.entries.some(entry => entry.seq > cursor && entry.kind === 'hud' &&
      entry.source === 'voice' && entry.text === subtitle);
  }, 'real RCON voice subtitle confirmation', timeoutMs);
  assertNoHudErrors(await stack.get('/api/trace'));
}
