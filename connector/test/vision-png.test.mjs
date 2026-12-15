import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { encodeVisionPng, VISION_PNG_LIMITS as limits } from '../vision-png.mjs';

// Independent offline PNG reader: table-based CRC, no encoder helpers reused.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function parse(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    assert.ok(offset + length + 12 <= png.length);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    let crc = 0xffffffff;
    for (const byte of png.subarray(offset + 4, offset + 8 + length)) {
      crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    }
    assert.equal((crc ^ 0xffffffff) >>> 0, png.readUInt32BE(offset + 8 + length));
    chunks.push({ type, data });
    offset += length + 12;
  }
  assert.equal(offset, png.length);
  assert.deepEqual(chunks.map(c => c.type), ['IHDR', 'IDAT', 'IEND']);
  const header = chunks[0].data;
  assert.equal(header.length, 13);
  assert.deepEqual([...header.subarray(8)], [8, 2, 0, 0, 0]);
  assert.equal(chunks[2].data.length, 0);
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const raw = inflateSync(chunks[1].data, { maxOutputLength: limits.maxInputBytes + limits.maxHeight });
  assert.equal(raw.length, height * (width * 3 + 1));
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const start = y * (width * 3 + 1);
    assert.equal(raw[start], 0);
    raw.copy(rgb, y * width * 3, start + 1, start + 1 + width * 3);
  }
  return { width, height, rgb };
}

test('offline proof: RGB8 pixels, row order, PNG framing and determinism', () => {
  for (const [width, height] of [[1, 1], [2, 3], [144, 96], [1024, 256], [256, 1024], [512, 512]]) {
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 73 + (i >>> 8)) & 255;
    const original = Buffer.from(rgb);
    const png = encodeVisionPng({ width, height, rgb });
    assert.ok(png.length <= limits.maxOutputBytes);
    assert.deepEqual(parse(png), { width, height, rgb });
    assert.deepEqual(encodeVisionPng({ width, height, rgb }), png);
    assert.deepEqual(rgb, original);
  }
});

test('subarray byte offsets and ordinary Uint8Array are respected; output owns its bytes', () => {
  const storage = new Uint8Array([99, 255, 0, 128, 88]);
  const rgb = storage.subarray(1, 4);
  const first = encodeVisionPng({ width: 1, height: 1, rgb });
  assert.deepEqual([...parse(first).rgb], [255, 0, 128]);
  rgb.fill(0);
  assert.deepEqual([...parse(first).rgb], [255, 0, 128]);
  const second = encodeVisionPng({ width: 1, height: 1, rgb });
  first.fill(0);
  assert.deepEqual([...parse(second).rgb], [0, 0, 0]);
});

test('invalid/unsafe dimensions and pixel budgets fail before RGB access', () => {
  const invalid = [0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1,
    Number.MAX_SAFE_INTEGER, '1', null, undefined, 1n];
  for (const value of invalid) {
    assert.throws(() => encodeVisionPng({ width: value, height: 1, rgb: null }), RangeError);
    assert.throws(() => encodeVisionPng({ width: 1, height: value, rgb: null }), RangeError);
  }
  for (const [width, height] of [[1025, 1], [1, 1025], [513, 512], [1024, 1024]]) {
    assert.throws(() => encodeVisionPng({ width, height, rgb: null }), RangeError);
  }
  assert.throws(() => encodeVisionPng(), RangeError);
});

test('only exact-length non-shared packed RGB8 is admitted', () => {
  for (const rgb of [null, undefined, [0, 0, 0], [NaN, 0, 0], 'abc', {},
    new Float32Array(3), new Uint16Array(3), new Uint8ClampedArray(3),
    new ArrayBuffer(3), new DataView(new ArrayBuffer(3)),
    Buffer.alloc(2), Buffer.alloc(4), Buffer.alloc(limits.maxInputBytes + 1),
    new Uint8Array(new SharedArrayBuffer(3))]) {
    assert.throws(() => encodeVisionPng({ width: 1, height: 1, rgb }), TypeError);
  }
  const detached = new Uint8Array(3);
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  assert.throws(() => encodeVisionPng({ width: 1, height: 1, rgb: detached }), TypeError);
});

test('output cap is fixed, validated, and checked conservatively before allocation', () => {
  const input = { width: 1, height: 1, rgb: Buffer.alloc(3) };
  for (const maxOutputBytes of [0, -1, 1.5, NaN, Infinity, '800000', null,
    Number.MAX_SAFE_INTEGER, limits.maxOutputBytes + 1]) {
    assert.throws(() => encodeVisionPng({ ...input, maxOutputBytes }), RangeError);
  }
  assert.throws(() => encodeVisionPng({ ...input, maxOutputBytes: 1 }), /before allocation/);
  // 4 filtered bytes + one 5-byte stored-block allowance + 64 slack + 57 framing.
  assert.throws(() => encodeVisionPng({ ...input, maxOutputBytes: 129 }), /before allocation/);
  const png = encodeVisionPng({ ...input, maxOutputBytes: 130 });
  assert.ok(png.length <= 130);
  assert.deepEqual(parse(png).rgb, input.rgb);
  assert.ok(Object.isFrozen(limits));
});
