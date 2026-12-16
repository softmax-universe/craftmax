// Shared real-gate assertion for Rust-generated replies and native Wasm smoke.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { filterLine, rules } from '../index.js';
import { OwnerTextGate } from '../owner.js';

export async function checkFactoryReply(text) {
  assert.match(text, /filed a Factory ticket/);
  assert.doesNotMatch(text, /[a-z0-9]{24,}/i);
  const root = mkdtempSync(join(tmpdir(), 'factory-reply-gate-'));
  try {
    for (const data_class of ['minor', 'adult']) for (const mode of ['strict-allowlist', 'blocklist-moderation']) {
      const policy = { data_class, mode, reply_chars: { minor: 120, adult: 300 }, owner_online: true, reply_allowed: true };
      assert.deepEqual(filterLine(text, policy, [], 'answer'), { text, decision: 'allow', rule: 'allowed' });
      // Control: the original ticket-bearing response is still rejected, not whitelisted.
      assert.notEqual(filterLine("I filed Factory ticket dd38d9be524d607abcdef0123456789abc.", policy, [], 'answer').decision, 'allow');
      const gate = new OwnerTextGate(root, `p_${data_class}_${mode}`);
      const out = await gate.send({ kind: 'mc.reply', body: 'h_pip', correlation_id: 'factory-reply', payload: { text } },
        () => ({ owner: gate.owner, available: true, policy }), async sent => {
          assert.equal(sent.payload.text, text);
          assert.notEqual(sent.payload.text, rules.fallback);
          return { kind: 'mc.result', body: sent.body, correlation_id: sent.correlation_id,
            payload: { status: 'done', code: 'shown', evidence: { shown: text } } };
        });
      assert.equal(out.sent, true);
      assert.equal(out.decision, 'allow');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}
// Node's directory-wide test discovery also loads this helper without input.
// Rust supplies the actual emitted speech explicitly for the gate assertion.
if (process.argv[2] !== undefined && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await checkFactoryReply(process.argv[2]);