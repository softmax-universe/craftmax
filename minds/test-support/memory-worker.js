// Durable deterministic adapter fixture; no live world/provider is contacted.
import fs from 'node:fs';
import path from 'node:path';
import { HelperRuntime } from '../memory/index.js';
const [root, boundary = '', count = '0', destination = 'target'] = process.argv.slice(2);
const rt = new HelperRuntime(root, 'helper-memory');
const from = { x: 1, y: 64, z: 1 }, target = { x: 4, y: 64, z: 1 };
const worldFile = path.join(root, 'fixture-world.json');
if (!fs.existsSync(worldFile)) fs.writeFileSync(worldFile, JSON.stringify({ blocks: { '1,64,1': 'minecraft:stone' }, hand: null, receipts: {}, mutations: 0 }));
let checkpoints = 0, deliveries = 0;
const save = rt.store.save.bind(rt.store);
rt.store.save = s => {
  const out = save(s);
  if (boundary === 'step' && ++checkpoints === Number(count)) process.kill(process.pid, 'SIGKILL');
  return out;
};
if (!rt.snapshot().core.job) rt.accept({ kind: 'job.start', body: 'helper-memory', payload: {
  id: 'move-1', kind: 'move-block', params: { from, to: destination === 'storage' ? 'storage' : target, block: 'minecraft:stone' },
} }, {readerId:'p_owner'});
await rt.drain(async action => {
  const w = JSON.parse(fs.readFileSync(worldFile));
  if (w.receipts[action.correlation_id]) return w.receipts[action.correlation_id];
  const p = action.payload, key = `${p.x},${p.y},${p.z}`;
  let code, evidence = {};
  if (action.kind === 'mc.goto') { code = 'arrived'; w.position = { x: p.x, y: p.y, z: p.z }; evidence.pos = w.position; }
  else if (action.kind === 'mc.dig') {
    if (w.blocks[key] !== p.expectedBlock || w.hand) throw new Error('invalid fixture dig');
    delete w.blocks[key]; w.hand = p.expectedBlock; w.mutations++;
    code = 'broken'; evidence.changed = [{ pos: { x: p.x, y: p.y, z: p.z }, from: p.expectedBlock, to: 'minecraft:air' }];
  } else if (action.kind === 'mc.place') {
    if (w.blocks[key] || w.hand !== p.block) throw new Error('invalid fixture placement');
    w.blocks[key] = p.block; w.hand = null; w.mutations++;
    code = 'placed'; evidence.changed = [{ pos: { x: p.x, y: p.y, z: p.z }, from: 'minecraft:air', to: p.block }];
  } else if (action.kind === 'mc.reply') { code = 'shown'; w.reply = p.text; }
  else throw new Error('unexpected fixture action');
  const receipt = { kind: 'mc.result', body: action.body, correlation_id: action.correlation_id, payload: { status: 'done', code, evidence } };
  w.receipts[action.correlation_id] = receipt;
  fs.writeFileSync(worldFile, JSON.stringify(w));
  if (boundary === 'delivery' && ++deliveries === Number(count)) process.kill(process.pid, 'SIGKILL');
  return receipt;
});
console.log(JSON.stringify({ status: rt.snapshot().core.job.status, world: JSON.parse(fs.readFileSync(worldFile)) }));
