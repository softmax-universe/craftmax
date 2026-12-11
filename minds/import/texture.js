import { inflateSync } from 'node:zlib';

export const MAX_VERTICES = 24576;
export const MAX_TRIANGLES = 8192;
const MAX_BYTES = 8 * 1024 * 1024;
export function requireThat(ok, message) {
  if (!ok) throw new Error(`mesh import: ${message}`);
}
export function bytesOf(input) {
  requireThat(input instanceof Uint8Array, 'expected bytes');
  requireThat(input.byteLength <= MAX_BYTES, 'resource exceeds 8 MiB');
  return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
}
export function textOf(input) {
  const s = new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(input));
  requireThat(!s.includes('\0'), 'NUL in text');
  return s;
}
export function relativeResource(name) {
  requireThat(typeof name === 'string' && name.length > 0 && name.length <= 1024 &&
    !/[\\\x00-\x20:#?%]/.test(name) && !name.startsWith('/') &&
    name.split('/').every(p => p !== '' && p !== '.' && p !== '..'), 'non-local resource path');
  return name;
}
export function parserContext(input, readResource, budget = {}) {
  let total = bytesOf(input).length, files = 1;
  const cache = new Map();
  const check = () => budget.check?.();
  const limit = Math.min(MAX_TRIANGLES, budget.maxTriangles ?? budget.triangleLimit ?? MAX_TRIANGLES);
  requireThat(Number.isInteger(limit) && limit > 0, 'invalid triangle budget');
  return { check, limit, async read(name) {
    relativeResource(name); check();
    if (!cache.has(name)) {
      requireThat(++files <= 32, 'resource file limit');
      const b = bytesOf(await readResource(name));
      total += b.length;
      requireThat(total <= 16 * 1024 * 1024, 'total resource byte limit');
      cache.set(name, b);
    }
    check(); return cache.get(name);
  } };
}
export function linearByte(n) {
  requireThat(Number.isFinite(n) && n >= 0 && n <= 1, 'colour outside [0,1]');
  return Math.round(255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055));
}
function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
// Deliberately bounded PNG subset: noninterlaced, 8-bit gray/RGB/indexed/gray-alpha/RGBA.
// No native image plugins, network, profiles, scripts or unbounded inflate allocations.
export function decodePNG(input, budget = {}) {
  const b = bytesOf(input), check = () => budget.check?.();
  requireThat(b.length >= 45 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])), 'not PNG');
  let p = 8, width, height, type, channels, palette, transparency, ended = false, idatEnded = false;
  const chunks = [];
  while (p < b.length) {
    check();
    requireThat(p + 12 <= b.length, 'truncated PNG chunk');
    const len = b.readUInt32BE(p), tag = b.toString('ascii', p + 4, p + 8);
    requireThat(len <= MAX_BYTES && p + 12 + len <= b.length, 'PNG chunk bounds');
    requireThat(crc32(b.subarray(p + 4, p + 8 + len)) === b.readUInt32BE(p + 8 + len), 'PNG CRC mismatch');
    const data = b.subarray(p + 8, p + 8 + len);
    requireThat(width !== undefined || tag === 'IHDR', 'PNG IHDR must be first');
    if (tag === 'IHDR') {
      requireThat(width === undefined && len === 13, 'invalid PNG IHDR');
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); type = data[9];
      channels = ({0:1,2:3,3:1,4:2,6:4})[type];
      requireThat(width > 0 && height > 0 && width <= 2048 && height <= 2048 && width * height <= 1048576,
        'PNG dimensions exceed bounds');
      requireThat(data[8] === 8 && channels && data[10] === 0 && data[11] === 0 && data[12] === 0,
        'unsupported PNG encoding (requires noninterlaced 8-bit)');
    } else if (tag === 'PLTE') {
      requireThat(!palette && !chunks.length && len > 0 && len <= 768 && len % 3 === 0 && type !== 0 && type !== 4, 'invalid PNG palette');
      palette = data;
    } else if (tag === 'tRNS') {
      requireThat(!transparency && !chunks.length && ((type === 3 && palette && len <= palette.length / 3) ||
        (type === 0 && len === 2) || (type === 2 && len === 6)), 'invalid PNG transparency');
      transparency = data;
    } else if (tag === 'IDAT') {
      requireThat(!idatEnded && (type !== 3 || palette), 'invalid PNG IDAT order'); chunks.push(data);
    } else if (tag === 'IEND') {
      requireThat(len === 0 && chunks.length > 0 && p + 12 === b.length, 'invalid PNG IEND'); ended = true;
    } else {
      requireThat(/^[a-z][A-Za-z]{3}$/.test(tag) && !['acTL','fcTL','fdAT'].includes(tag), 'unsupported PNG chunk');
      if (chunks.length) idatEnded = true;
    }
    p += len + 12;
  }
  requireThat(ended, 'missing PNG IEND');
  const stride = width * channels, size = (stride + 1) * height;
  const raw = inflateSync(Buffer.concat(chunks), { maxOutputLength: size });
  requireThat(raw.length === size, 'PNG inflated length mismatch');
  const pixels = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    check();
    const filter = raw[y * (stride + 1)], row = new Uint8Array(stride);
    requireThat(filter <= 4, 'invalid PNG filter');
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0, c = x >= channels ? prev[x - channels] : 0, up = prev[x];
      const d = a + up - c, pa = Math.abs(d - a), pb = Math.abs(d - up), pc = Math.abs(d - c);
      const predict = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? up : filter === 3 ? Math.floor((a + up) / 2) : pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      row[x] = (raw[y * (stride + 1) + x + 1] + predict) & 255;
    }
    for (let x = 0; x < width; x++) {
      const s = x * channels, t = (y * width + x) * 4;
      let r, g, bl, alpha = 255;
      if (type === 3) {
        const i = row[s]; requireThat(i * 3 < palette.length, 'PNG palette index');
        [r,g,bl] = palette.subarray(i * 3, i * 3 + 3); alpha = transparency?.[i] ?? 255;
      } else if (type === 0 || type === 4) {
        r = g = bl = row[s];
        if (type === 4) alpha = row[s + 1];
        else if (transparency && r === transparency.readUInt16BE(0)) alpha = 0;
      } else {
        [r,g,bl] = row.subarray(s, s + 3);
        if (type === 6) alpha = row[s + 3];
        else if (transparency && r === transparency.readUInt16BE(0) && g === transparency.readUInt16BE(2) && bl === transparency.readUInt16BE(4)) alpha = 0;
      }
      pixels.set([r,g,bl,alpha], t);
    }
    prev = row;
  }
  check(); return { width, height, pixels };
}
