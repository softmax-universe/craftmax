// Deterministic adversarial corpus: the production decoder+schema boundary, not
// a mock parser. Socket teardown/routing is separately tested in security.test.
import assert from 'node:assert/strict';
import { decodeFrame } from '../security.mjs';
const count = Number(process.argv[2] ?? 1_000_000);
assert.ok(Number.isSafeInteger(count) && count >= 1_000_000);
assert.equal(typeof global.gc, 'function', 'run with --expose-gc');
let seed = 0x73c0ffee;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
const samples = [];
let rejected = 0;
const kinds = Array(10).fill(0);
const start = performance.now();
function frame(i) {
  const n = next();
  switch (i % 10) {
    case 0: return Buffer.from('{"broken":' + n);
    case 1: return Buffer.from(JSON.stringify({jsonrpc:'2.0', method:'mc.heard', params:{seq:n, hostile:n}}));
    case 2: return Buffer.from('['.repeat(33 + n % 128) + '0' + ']'.repeat(33 + n % 128));
    case 3: return Buffer.from(JSON.stringify({[String(n)]: 'x'.repeat(16385 + n % 64)}));
    case 4: return Buffer.from([0xff, n & 255]);
    case 5: return Buffer.alloc(65537 + n % 64, 32);
    case 6: return Buffer.from(JSON.stringify({jsonrpc:'2.0', id:String(n), error:{code:'invalid', message:'bad'}}));
    case 7: return Buffer.from(JSON.stringify(Array(8193 + n % 8).fill(0)));
    case 8: return Buffer.from('{"x":"\\u' + n.toString(16).slice(0, 3) + 'Z"}');
    default: return Buffer.from(JSON.stringify({jsonrpc:'2.0', method:'unknown.'+n, params:{}}));
  }
}
for (let i = 0; i < count; i++) {
  try { decodeFrame(frame(i)); assert.fail('malformed frame accepted'); }
  catch (e) {
    // Syntax/type (fatal UTF8) and explicit boundary/schema rejections are expected.
    // Stack overflow, assertion errors and implementation errors must fail the run.
    if (!(e instanceof SyntaxError || e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA' ||
      /^wire (frame|depth|string|key|node) limit$|^invalid wire message$/.test(e.message))) throw e;
    rejected++; kinds[i % 10]++;
  }
  if ((i + 1) % 100_000 === 0) {
    global.gc();
    const m = process.memoryUsage();
    samples.push({frames:i+1, heapUsed:m.heapUsed, rss:m.rss});
  }
}
// A fixed 128MiB heap catches retention/OOM. Post-warmup samples must remain
// within a 16MiB heap / 64MiB RSS envelope; ten points are evidence, not a proof
// for all inputs or all-time memory usage. Nothing accumulates frames/errors.
const steady = samples.slice(1);
const spread = k => Math.max(...steady.map(x=>x[k])) - Math.min(...steady.map(x=>x[k]));
assert.ok(spread('heapUsed') < 16*1024*1024);
assert.ok(spread('rss') < 64*1024*1024);
assert.equal(rejected,count);
console.log(JSON.stringify({seed:'0x73c0ffee',frames:count,rejected,kinds,crashes:0,
  heapCapMiB:128,heapSpread:spread('heapUsed'),rssSpread:spread('rss'),samples,elapsed_ms:performance.now()-start},null,2));
