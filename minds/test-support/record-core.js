// Explicit maintenance command, never run by tests. Synthetic adapter inputs;
// outputs are captured from real reducer execution, not a live model or server.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { initialMemory } from '../core/index.js';
import { canonicalJSON, recordingKey } from '../model-port/index.js';
import { body, start, done, twice, blocked } from './core-harness.js';
const digest = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');
let memory = initialMemory(body);
const rows = [];
function record(event) {
  const out = twice(event, memory);
  rows.push({ event, actions: out.actions, memory_sha256: digest(out.memory) });
  memory = out.memory;
}
for (let i = 0; i < 200; i++) {
  record(start(`recorded-${i}`));
  for (let j = 0; j < 4; j++) record(done(memory.inFlight));
}
await mkdir(new URL('../test/fixtures/', import.meta.url), { recursive: true });
await writeFile(new URL('../test/fixtures/pure-1000.jsonl', import.meta.url), rows.map(canonicalJSON).join('\n') + '\n');
const request = blocked().actions.find(a => a.kind === 'llm.complete').payload;
const reply = { plan: [{ kind: 'mc.place', payload: { x: 4, y: 64, z: 1, block: 'minecraft:stone', face: 'east' } }] };
await writeFile(new URL(`../../evals/recordings/${recordingKey(request)}.json`, import.meta.url), canonicalJSON({ version: 1, request, reply }) + '\n');
console.log(`Recorded ${rows.length} reducer steps and one authored replan fixture`);
