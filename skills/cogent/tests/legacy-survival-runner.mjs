// TEST ONLY: preserve imported strategies' synthetic descent/placement scenarios.
// These verbs are not alternate CraftMax wire schemas and cannot enter production.
import { MinecraftRunner as CanonicalRunner } from '../runner.mjs';
import { translate as canonicalTranslate } from '../adapter.mjs';
import { validate } from '../schema.mjs';
import { OPTIONAL_OPERATIONS, CANONICAL_SURVIVAL_OPERATIONS, optionalArgs, optionalPayload, validateOptionalReceipt } from './legacy-survival-contract.mjs';
export function translate(act, config) {
  const op = `mc.${act.kind}`;
  if (!OPTIONAL_OPERATIONS.includes(op) || CANONICAL_SURVIVAL_OPERATIONS.includes(op)) return canonicalTranslate(act, config);
  const args = {}, allowed = new Set(Object.keys(optionalArgs[op].properties));
  for (const [key, value] of Object.entries(act)) {
    if (['kind', 'tag', 'timeout'].includes(key)) continue;
    if (!allowed.has(key)) throw new Error(`unsupported ${op} argument: ${key}`);
    args[key] = value;
  }
  const payload = { body: config.body, deadline_s: act.timeout ?? 60, args };
  validate(payload, optionalPayload(op));
  return { op, name: config.operations[op], payload };
}
export class MinecraftRunner extends CanonicalRunner {
  static protocol = 'test-only-legacy-survival';
  translateAct(act) { return translate(act, this.config); }
  validateActReceipt(raw, op, payload) {
    return OPTIONAL_OPERATIONS.includes(op) ? validateOptionalReceipt(raw, op, payload) : super.validateActReceipt(raw, op, payload);
  }
}
