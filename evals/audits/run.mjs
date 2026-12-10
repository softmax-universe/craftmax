import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { TextDecoder } from 'node:util';
import { pathToFileURL } from 'node:url';
import { auditActionStalls, MAX_ROWS, INVALID_INPUT } from './action-stalls.mjs';

export const MAX_BYTES = 16 * 1024 * 1024;
export const MAX_ROW_BYTES = 1_048_576;

export function readActionStallLog(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const before = fstatSync(fd);
    if (!before.isFile() || before.size > MAX_BYTES) throw Error();
    // A concurrent grower cannot turn a bounded stat into an unbounded read.
    const bytes = Buffer.alloc(before.size + 1);
    let length = 0, n;
    while (length < bytes.length && (n = readSync(fd, bytes, length, bytes.length - length, null)) > 0) length += n;
    const after = fstatSync(fd);
    if (length !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw Error();
    if (length && bytes[length - 1] !== 10) throw Error();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const rows = [];
    for (let start = 0, end = 0; end < length; end++) if (bytes[end] === 10) {
      if (end === start || end - start + 1 > MAX_ROW_BYTES || rows.length >= MAX_ROWS) throw Error();
      rows.push(JSON.parse(decoder.decode(bytes.subarray(start, end)))); start = end + 1;
    }
    return rows;
  } catch { throw Error(INVALID_INPUT); }
  finally { if (fd !== undefined) closeSync(fd); }
}

export function main(args = process.argv.slice(2)) {
  try {
    if (args.length !== 2 || args[0] !== 'action-stalls') throw Error();
    const report = auditActionStalls(readActionStallLog(args[1]));
    console.log(JSON.stringify(report));
    // This is a diagnostic, never a launch gate: flags/uncertainty are data.
    return 0;
  } catch {
    console.error(INVALID_INPUT);
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
