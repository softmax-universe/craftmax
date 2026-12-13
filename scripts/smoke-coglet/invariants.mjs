// Scenario-independent assertions over the sidecar HTTP/SSE projection (no DOM needed).
import assert from 'node:assert/strict';

export const bootInvariants = o => {
  assert.equal(o.status.play_profile, 'creative-sandbox', 'play_profile');
  assert.equal(o.status.reply_mode, 'blocklist-moderation', 'reply_mode');
  assert.equal(o.status.connected, true, 'helper connected');
  assert.ok(o.bodies.some(b => /\[AI\] Pip/.test(b.name)), '[AI] Pip auto-spawned');
  assert.equal(o.errors.length, 0, 'errors: ' + JSON.stringify(o.errors).slice(0, 400));
  const bad = o.coglets.filter(c => !['healthy', 'running', 'ready', 'ok', 'connected', 'active', 'projected'].includes(String(c.health).toLowerCase()));
  assert.deepEqual(bad.map(c => [c.name, c.health]), [], 'all coglets healthy');
  assert.equal(o.coglets.length, 15, '15 coglets (9 shared runtime + 5 memory projections + Pip body worker)');
  assert.equal(o.coglets.filter(c => c.name === 'body/Pip').length, 1, 'one Pip body worker');
  for (const name of ['memory/world', 'memory/skills', 'memory/profile', 'memory/timeline', 'memory/minecraft'])
    assert.ok(o.coglets.some(c => c.name === name), `${name} projection listed`);
};

export const noErrorSignals = (o, trace) => {
  assert.equal(o.errors.length, 0, 'errors: ' + JSON.stringify(o.errors).slice(0, 400));
  const text = JSON.stringify([o.errors, o.status.hud, trace?.entries?.filter?.(e => e.error || e.status === 'failed')]);
  for (const bad of [/DeadlineExceeded/, /custody revoked/, /HUD sync failed/]) assert.doesNotMatch(text, bad);
};

// Replies: natural English, bounded count, no duplicate spam.
export const naturalReplies = (replies, { max = 2 } = {}) => {
  const texts = replies.map(r => r.text);
  assert.ok(texts.length >= 1 && texts.length <= max, `1..${max} replies, got ${texts.length}: ${JSON.stringify(texts)}`);
  assert.equal(new Set(texts).size, texts.length, 'duplicate reply spam: ' + JSON.stringify(texts));
  for (const t of texts) {
    assert.match(t, /^[A-Za-z][\w\s,.'!?:;"“”’-]{1,300}$/, 'natural English: ' + t);
    assert.doesNotMatch(t, /\bh_[0-9a-f]{6,}\b|\b[0-9a-f]{16,}\b|\(-?\d+, ?-?\d+, ?-?\d+\)|mc\.|job_id|task_id/, 'no plumbing in speech: ' + t);
  }
};

export const questionnaire = /which (material|block|location|size)|where should|what (material|size)|what location|do you want me to ask|\bcoordinates?\b/i;
