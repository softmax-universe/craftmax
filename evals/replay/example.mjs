// Authored reducer-only example, not a Paper/story recording or a model score.
import { MindTape } from './mind.mjs';
import { initialMemory } from '../../minds/core/index.js';
import { createModelPort } from '../../minds/model-port/index.js';
import { body, start, done } from '../../minds/test-support/core-harness.js';

if (process.argv.length !== 3) throw Error('usage: node evals/replay/example.mjs NEW_TAPE');
const tape = new MindTape(process.argv[2], { body, initialMemory: initialMemory(body) });
try {
  let out = tape.advance(start());
  for (let i = 0; i < 3; i++) out = tape.advance(done(out.memory.inFlight));
  out = tape.advance({ kind: 'mc.result', body, correlation_id: out.memory.inFlight.action.correlation_id,
    payload: { status: 'rejected', code: 'occupied', note: 'placement blocked', evidence: {} } });
  const request = out.actions.find(a => a.kind === 'llm.complete');
  tape.advance({ ...await createModelPort().dispatch(request), body });
  tape.advance(done(out.memory.stop));
  tape.finish();
  console.log(JSON.stringify({ captured: 7, body, fixture: 'synthetic blocked-placement, recorded model port' }));
} finally { tape.close(); }
