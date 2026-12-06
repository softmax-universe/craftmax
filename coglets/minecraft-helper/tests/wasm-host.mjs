// Offline ABI probe only. No model, socket, ambient environment or production grant.
import { WASI } from 'node:wasi';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const { wasm, config, batches } = JSON.parse(input);
const root = mkdtempSync(join(tmpdir(), 'helper-abi-'));
try {
  for (const d of ['code', 'data']) mkdirSync(join(root, d));
  writeFileSync(join(root, 'code/helper.json'), JSON.stringify(config));
  const wasi = new WASI({ version: 'preview1', args: [], env: {}, preopens: { '/code': join(root, 'code'), '/data': join(root, 'data') }, returnOnExit: true });
  let instance;
  const actions = [];
  const copy = (p, n) => [...new Uint8Array(instance.exports.memory.buffer, p, n)];
  const module = await WebAssembly.compile(readFileSync(wasm));
  instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.wasiImport,
    coglet_v0: {
      emit: (p, n) => { actions.push(copy(p, n)); return 0; },
      timer: () => 0,
      llm: () => { throw Error('Unexpected inference'); },
      log: () => 0,
    },
  });
  wasi.initialize(instance);
  for (let i = 0; i < batches.length; i++) {
    const bytes = Uint8Array.from(batches[i]);
    const ptr = instance.exports.abi_alloc(bytes.length);
    new Uint8Array(instance.exports.memory.buffer, ptr, bytes.length).set(bytes);
    if (instance.exports.handle(ptr, bytes.length, BigInt(i + 1), BigInt(i + 1), 42n) !== 0) throw Error(`ABI wake ${i + 1} failed`);
  }
  process.stdout.write(JSON.stringify({ actions, state: readFileSync(join(root, 'data/helper-state.json'), 'utf8'), memory: readFileSync(join(root, 'data/memory-state.json'), 'utf8') }));
} finally { rmSync(root, { recursive: true, force: true }); }
