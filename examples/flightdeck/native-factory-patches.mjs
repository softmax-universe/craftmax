import { randomBytes } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { PatchLedger, normalizePatch } from './factory-patches.mjs';

const guidanceSchema = {
  type: 'object', additionalProperties: false, required: ['guidance'],
  properties: { guidance: { type: 'string' } },
};
const rejected = code => ({ status: 'rejected', code });
const textField = (payload, key, bytes) => {
  const text = payload?.[key];
  return Object.keys(payload ?? {}).length === 1 && typeof text === 'string' &&
    text.trim() && Buffer.byteLength(text) <= bytes ? text : undefined;
};

// Host side of Factory -> Fast Loop. The ticket guest has a closed request schema.
// The local proposal API compiles an operator's structured draft into an audited
// proposal and applies only operations this native deployment actually supports.
export class NativeFactoryPatches {
  #ledger = new PatchLedger();

  snapshot() { return this.#ledger.snapshot(); }

  async #draftGuidance(observed, dispatch, live, signal) {
    if (!observed || !live()) throw Error('Installed skill and live custody required');
    const correlation_id = randomBytes(16).toString('hex');
    signal.throwIfAborted();
    let cancellation;
    const stopped = new Promise((_, reject) => {
      cancellation = addAbortListener(signal, () => reject(Error('Factory generation custody revoked')));
    });
    let result;
    try { result = await Promise.race([stopped, dispatch({ kind: 'llm.complete', correlation_id, payload: {
      purpose: 'native-factory-skill-guidance', schema: guidanceSchema,
      prompt: JSON.stringify({
        instruction: 'Draft one short advisory usage note for this installed Minecraft skill. Keep its existing operation and arguments. Use the observed counters and installed description. Do not infer a specific cause from counts alone or claim new permissions or capabilities.',
        skill: observed,
      }),
    } }, { signal })]); }
    finally { cancellation[Symbol.dispose](); }
    if (!live()) throw Error('Factory generation custody revoked');
    let reply = result?.payload?.reply;
    if (typeof reply === 'string') {
      try { reply = JSON.parse(reply); }
      catch { throw Error('Factory did not generate valid skill guidance'); }
    }
    const guidance = textField(reply, 'guidance', 512);
    if (result?.kind !== 'llm.reply' || result.correlation_id !== correlation_id || result.payload?.error || !guidance)
      throw Error('Factory did not generate valid skill guidance');
    return { guidance };
  }

  async propose(draft, { product, live, observedSkills, dispatch, notify }) {
    const generate = typeof draft?.generate_skill === 'string' && Object.keys(draft).length === 1;
    const target = draft?.generate_skill;
    if (!generate && (typeof draft?.op !== 'string' || !Object.hasOwn(draft, 'op')))
      throw new TypeError('Explicit patch op required');
    const proposal = normalizePatch(generate
      ? { kind: 'skill', target, op: 'update', summary: `Update planner guidance for ${target}` }
      : draft);
    const observed = proposal.kind === 'skill' && observedSkills.find(skill => skill.id === proposal.target);
    if (generate && !observed) throw new TypeError('Installed skill required');
    if (!generate && !proposal.payload) throw new TypeError('Patch payload required');
    const id = randomBytes(16).toString('hex');
    const publish = (type, patch, receipt) => {
      const { payload, ...projection } = patch;
      try { notify(type, projection, receipt); } catch { /* Observer failure cannot change settlement. */ }
    };
    let patch = this.#ledger.propose(id, proposal, {
      source: generate ? 'factory_model' : 'flightdeck', generated: !generate, body: product.body,
      ...(observed && { observation: { uses: observed.uses, failures: observed.failures } }),
    });
    if (generate) {
      publish('generating', patch);
      try {
        const payload = await this.#draftGuidance(observed, dispatch, live, product.dispatchAbort.signal);
        patch = this.#ledger.generated(id, payload);
      } catch {
        const message = live() ? 'Factory skill generation failed' : 'Factory generation custody revoked';
        this.#ledger.failed(id, message);
        publish('generation_failed', patch);
        throw Error(message);
      }
    }
    publish('proposed', patch);
    this.#ledger.applying(id);
    publish('applying', patch);
    const started = performance.now();
    let outcome;
    try { outcome = await this.#apply(patch, product, live); }
    catch { outcome = rejected('application_unconfirmed'); }
    const { receipt } = this.#ledger.receipt(id, { ...outcome, ms: performance.now() - started });
    publish('settled', patch, receipt);
    return receipt;
  }

  async #apply({ id, kind, target, op, payload }, product, live) {
    if (!live()) return rejected('custody_revoked');
    if (kind === 'coglet') return rejected('manage_promotion_unavailable');
    if (kind === 'skill') {
      if (op !== 'update' || !product.hasInstalledSkill(target)) return rejected('skill_operation_unsupported');
      const guidance = textField(payload, 'guidance', 512);
      if (!guidance) return rejected('invalid_skill_guidance');
      product.setSkillGuidance(target, guidance);
      return { status: 'applied', code: 'planner_guidance_updated' };
    }
    if (target !== 'journal' || op !== 'add') return rejected('memory_operation_unsupported');
    const text = textField(payload, 'text', 1024);
    // Match the pinned Index's per-record term limits before opening a guest step.
    if (!text || /[A-Za-z0-9]{65}/.test(text) || new Set(text.toLowerCase().match(/[a-z0-9]+/g)).size > 128) return rejected('invalid_journal_text');
    const record_hash = await product.appendFactoryJournal(id, text);
    if (!live() || !/^[a-f0-9]{64}$/.test(record_hash)) return rejected('application_unconfirmed');
    return { status: 'applied', code: 'native_memory_committed', record_hash };
  }
}
