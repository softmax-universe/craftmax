import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EpisodicTimeline } from './episodic-timeline.mjs';
import { RequestMemory } from './request-memory.mjs';

function initializedBodies(root) {
  return readdirSync(root, { withFileTypes: true }).filter(entry =>
    entry.isDirectory() && /^h_[0-9A-Za-z_-]{1,70}$/.test(entry.name) &&
    ['deployment.json', 'runtime.wal', 'guests/product.wal'].every(file => {
      const stat = lstatSync(join(root, entry.name, file), { throwIfNoEntry: false });
      return stat?.isFile() && stat.size > 0;
    })
  ).map(entry => entry.name).sort();
}

function mergeById(rows, limit) {
  const merged = new Map();
  for (const row of rows) {
    merged.delete(row.id);
    merged.set(row.id, row);
  }
  return [...merged.values()].slice(-limit);
}

export function mergeOwnerHistory({ directory, root, owner, requestMemory, timeline }) {
  const marker = join(root, 'owner', 'legacy-history-v1');
  if (existsSync(marker)) return;
  const bodies = initializedBodies(root);
  // Legacy requests have no timestamps. Merge in body ID order, then prefer the shared copy.
  const requests = bodies.map(body => new RequestMemory(join(root, body, 'request-memory.json')));
  requestMemory.requests = mergeById([...requests.flatMap(m => m.requests), ...requestMemory.requests], 24);
  requestMemory.skills = mergeById([...requests.flatMap(m => m.skills), ...requestMemory.skills], 32);

  // The old timeline filename omitted the world. Leave ambiguous histories in place.
  const coworld = join(directory, 'coworld');
  const otherBodies = new Set(readdirSync(coworld, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name) && join(coworld, entry.name) !== root)
    .flatMap(entry => initializedBodies(join(coworld, entry.name))));
  const legacy = bodies.filter(body => !otherBodies.has(body)).flatMap(body => {
    const key = createHash('sha256').update(JSON.stringify({ owner, body })).digest('hex');
    return new EpisodicTimeline({ file: join(directory, 'episodic-timeline', key + '.json'), limit: timeline.limit }).entries;
  });
  if (legacy.length) {
    const unique = new Map();
    for (const entry of [...legacy, ...timeline.entries]) {
      const { at, until, category, count, text, data } = entry;
      unique.set(JSON.stringify([at, until, category, count, text, data]), entry);
    }
    timeline.entries = [...unique.values()].sort((a, b) => a.at - b.at || a.until - b.until)
      .slice(-timeline.limit).map((entry, index) => ({ ...entry, id: index + 1, loaded: true }));
    timeline.seq = timeline.entries.length;
    timeline.flush();
    timeline.touch();
  }
  requestMemory.save();
  // Record completion after both histories have been written.
  writeFileSync(marker, '', { mode: 0o600 });
}
