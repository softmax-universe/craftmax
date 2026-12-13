import test from 'node:test';
import { checkFactoryReply } from '../test-support/check-factory-reply.mjs';

test('Factory confirmation survives the real reply-filter and OwnerTextGate without fallback', async () => {
  // Rust factory_reply.rs and native factory_smoke.mjs feed actual guest output
  // through this same assertion; this is also part of the ordinary Node suite.
  await checkFactoryReply("I don't know how to do that yet. I filed a Factory ticket to add it.");
});
