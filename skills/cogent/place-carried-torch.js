// Standalone, unregistered Minecraft policy. Emits one canonical act, never IO.
import { registration, capability, translate } from './adapter.mjs';
import { validateOptionalReceipt } from './survival-contract.mjs';
import { insideClaim } from './worksites.mjs';

// Host supplies fresh normalized state plus {config, registry, app, body, now}.
// The stock/claim checks are admission only: placement geometry stays native.
export function policy(o, m) {
  if (m.terminal) return structuredClone(m.terminal);
  const fail = reason => {
    m.terminal = { failed: reason };
    return structuredClone(m.terminal);
  };
  const c = o.config;
  if (!c || o.app !== c.app || o.body !== c.body || o.connected !== true)
    return fail('custody_changed: configured app/body observation required');
  if (!o.owner?.player || o.owner.player !== c.owner || o.owner.online !== true
      || !o.owner.stop_epoch || !o.owner.presence_epoch)
    return fail('custody_changed: fresh online owner and custody epochs required');
  if (!Number.isSafeInteger(o.now) || !Number.isSafeInteger(o.observedAt)
      || o.now < o.observedAt || o.now - o.observedAt > 5000
      || !Number.isSafeInteger(o.sequence) || o.sequence < 1
      || (m.lastSequence !== undefined && (o.sequence <= m.lastSequence || o.observedAt < m.lastAt)))
    return fail('stale_observation: fresh monotonic state required');
  m.lastSequence = o.sequence; m.lastAt = o.observedAt;
  if (o.truncated !== false || !(o.own?.hp > 0) || o.bodyTask !== null)
    return fail('unsafe_observation: complete idle living body required');
  if (!insideClaim(o.claim, o.own?.pos))
    return fail('not_in_claim: current enforced claim observation required');
  const scope = JSON.stringify([c.app, c.body, c.owner, o.task?.id,
    o.owner.stop_epoch, o.owner.presence_epoch, o.claim]);
  if (m.scope !== undefined && m.scope !== scope)
    return fail('custody_changed: torch attempt retired');
  m.scope = scope;
  const p = o.task?.params ?? {};
  if (!o.task?.id || Object.keys(p).some(k => !['force', 'timeout'].includes(k))
      || (p.force !== undefined && typeof p.force !== 'boolean')
      || (p.timeout !== undefined && (!Number.isSafeInteger(p.timeout) || p.timeout < 1 || p.timeout > 60)))
    return fail('invalid_params: only force and bounded timeout are supported');
  const act = { kind: 'torch', force: p.force ?? false, timeout: p.timeout ?? 10 };
  const intent = JSON.stringify(act);
  if (m.intent !== undefined && m.intent !== intent) return fail('target_changed: immutable torch intent required');
  if (m.sent) {
    if (o.act?.tag !== m.tag) return fail('outcome_unknown: missing matching torch receipt; never replay');
    let receipt;
    try {
      const { tag, ...raw } = o.act; // Policy correlation is not a wire field.
      validateOptionalReceipt(raw, 'mc.torch', m.payload);
      receipt = { ...raw, tag };
    }
    catch { return fail('outcome_unknown: invalid torch receipt; never replay'); }
    if (receipt.status !== 'done') {
      m.terminal = { failed: `${receipt.code}: ${receipt.note ?? ''}`, receipt: structuredClone(receipt) };
    } else {
      // lit/placed=false is successful no-op evidence, not an inferred mutation.
      m.terminal = { done: true, receipt: structuredClone(receipt) };
    }
    return structuredClone(m.terminal);
  }
  const stock = o.items?.['minecraft:torch'];
  if (!Number.isSafeInteger(stock) || stock < 1) return fail('missing_materials: carried minecraft:torch required');
  try {
    const { name, payload } = translate(act, c);
    capability(registration(o.registry, c), 'act', name, payload);
    m.payload = payload;
  } catch (error) { return fail(`unsupported_capability: ${error.message}`); }
  // The host must persist this memory and intent before dispatch; uncertainty
  // retires the attempt, even if a later call receives a delayed receipt.
  m.sent = true; m.intent = intent; m.tag = `${o.task.id}:${o.sequence}:torch`;
  return { act: { ...act, tag: m.tag } };
}
