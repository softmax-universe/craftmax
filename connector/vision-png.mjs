import { deflateSync } from 'node:zlib';

// Offline host leaf for packed, row-major POV RGB8. No renderer or send sites.
export const VISION_PNG_LIMITS = Object.freeze({
  maxWidth: 1024,
  maxHeight: 1024,
  maxPixels: 262144,
  maxInputBytes: 786432,
  maxOutputBytes: 800000,
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  result.write(type, 4, 4, 'ascii');
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}

/**
 * Encode packed Uint8Array/Buffer RGB8 to a fresh PNG Buffer, or throw.
 * Dimensions and byte budgets are checked before image/output allocation.
 * maxOutputBytes may only tighten the fixed cap. Admission uses a conservative
 * stored-DEFLATE bound, not compression luck; a small budget may reject even
 * compressible pixels. Only IHDR/IDAT/IEND are emitted (no metadata/assets).
 */
export function encodeVisionPng({ width, height, rgb,
  maxOutputBytes = VISION_PNG_LIMITS.maxOutputBytes } = {}) {
  const limits = VISION_PNG_LIMITS;
  if (!Number.isSafeInteger(width) || width < 1 || width > limits.maxWidth
      || !Number.isSafeInteger(height) || height < 1 || height > limits.maxHeight) {
    throw new RangeError('invalid PNG dimensions');
  }
  const pixels = width * height;
  const inputBytes = pixels * 3;
  if (pixels > limits.maxPixels || inputBytes > limits.maxInputBytes) {
    throw new RangeError('PNG pixel/input limit exceeded');
  }
  if (!(rgb instanceof Uint8Array) || rgb.buffer instanceof SharedArrayBuffer
      || rgb.byteLength !== inputBytes) {
    throw new TypeError('RGB must be an exact-length, non-shared Uint8Array');
  }
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1
      || maxOutputBytes > limits.maxOutputBytes) {
    throw new RangeError('invalid PNG output budget');
  }
  const stride = width * 3;
  const filteredBytes = inputBytes + height;
  // zlib level 0 uses stored blocks. Overbudget with at least one 5-byte
  // header per 1024 bytes plus slack, zlib wrapper, and 57 PNG framing bytes.
  const outputBound = filteredBytes + 5 * Math.ceil(filteredBytes / 1024) + 64 + 57;
  if (outputBound > maxOutputBytes) {
    throw new RangeError('PNG output budget exceeded before allocation');
  }
  const rows = Buffer.alloc(filteredBytes); // filter 0 for every scanline
  for (let y = 0; y < height; y++) {
    rows.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const compressed = deflateSync(rows, { level: 0, maxOutputLength: maxOutputBytes - 57 });
  if (compressed.length + 57 > maxOutputBytes) {
    throw new RangeError('PNG output limit exceeded');
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // RGB8, no alpha, non-interlaced
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0)),
  ]);
}
