// Local CLI/file smoke: exercises the same module as viewer.html, no network.
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { LIMITS, parseTape, createPlayback } from './tape.mjs';
try {
  if (process.argv.length !== 3) throw Error('usage: node ops/replay-viewer/play.mjs tape.jsonl');
  const fd = openSync(process.argv[2], constants.O_RDONLY | constants.O_NONBLOCK);
  let raw;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > LIMITS.bytes) throw Error('regular file <=4 MiB required');
    const buf = Buffer.alloc(LIMITS.bytes + 1); let used = 0;
    while (used < buf.length) {
      const n = readSync(fd, buf, used, buf.length - used, null);
      if (!n) break;
      used += n;
    }
    if (used > LIMITS.bytes) throw Error('input bytes exceeded');
    raw = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, used));
  } finally { closeSync(fd); }
  const tape = parseTape(raw), playback = createPlayback(tape);
  const initial = playback.state(), final = playback.seek(tape.frames - 1);
  if (!isDeepStrictEqual(playback.reset(), initial) ||
      !isDeepStrictEqual(playback.seek(tape.frames - 1), final)) throw Error('seek equality failed');
  console.log(JSON.stringify({ frames: tape.frames, actors: tape.actors, initial, final, seekEquality: true }));
} catch (e) {
  // No untrusted filenames/content in refusal output.
  console.error(e.name === 'TapeError' ? e.message : 'Local playback refused (usage, file or UTF-8)');
  process.exitCode = 1;
}
