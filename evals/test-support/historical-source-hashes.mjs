import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

// Parse byte lengths, never lines of blob content: sources can contain arbitrary
// binary bytes, including newlines and text resembling a cat-file header.
export function parseBatchHashes(output, requests) {
  const hashes = new Map();
  let offset = 0;
  for (const request of requests) {
    const end = output.indexOf(10, offset);
    if (end < 0) throw new Error(`Truncated cat-file header: ${request}`);
    const header = output.subarray(offset, end).toString('utf8');
    const match = /^([0-9a-f]{40}|[0-9a-f]{64}) blob (0|[1-9][0-9]*)$/.exec(header);
    if (!match) throw new Error(`Invalid or missing cat-file blob: ${request}: ${header}`);
    const size = Number(match[2]);
    offset = end + 1;
    if (!Number.isSafeInteger(size) || size > output.length - offset - 1)
      throw new Error(`Truncated cat-file body: ${request}`);
    const body = output.subarray(offset, offset + size);
    offset += size;
    if (output[offset++] !== 10) throw new Error(`Invalid cat-file delimiter: ${request}`);
    hashes.set(request, createHash('sha256').update(body).digest('hex'));
  }
  if (offset !== output.length) throw new Error('Unexpected trailing cat-file output');
  return hashes;
}

// Bound both request fanout and buffered output. A failed/missing/oversized
// object is an error, never a partial hash cache or a skipped source check.
export function historicalSourceHashes(cwd, revision, paths) {
  const unique = [...new Set(paths)];
  const requests = unique.map(path => {
    const request = `${revision}:${path}`;
    if (/[\r\n\0]/.test(request)) throw new Error('Invalid cat-file request');
    return request;
  });
  const hashes = new Map();
  for (let start = 0; start < requests.length; start += 64) {
    const batch = requests.slice(start, start + 64);
    const output = execFileSync('git', ['cat-file', '--batch'], {
      cwd, input: batch.join('\n') + '\n', maxBuffer: 64 * 1024 * 1024, timeout: 30_000,
    });
    const parsed = parseBatchHashes(output, batch);
    for (let i = 0; i < batch.length; i++) hashes.set(unique[start + i], parsed.get(batch[i]));
  }
  return hashes;
}
