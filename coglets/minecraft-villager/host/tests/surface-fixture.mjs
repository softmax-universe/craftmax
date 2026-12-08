// Private offline test child. NOT an enrollment or product actuator endpoint.
import { readFileSync } from 'node:fs';
import { MinecraftSurface } from '../../../../connector/runtime/minecraft-surface.mjs';
import { dialogue } from '../../../../minds/village-director/dialogue.js';
const { assigned, listener, time } = JSON.parse(readFileSync(0, 'utf8'));
const events = [];
const location = { world: 'offline-village', pos: { x: 0, y: 78, z: 6 } };
const surface = new MinecraftSurface({
  binding: { type: 'villager', body: assigned.body, owner: assigned.owner,
    executor: assigned.executor, target: assigned.target },
  client: { act: async (op, body, args) => ({ source: 'adapter', result: {
    status: 'done', code: op === 'villager.move' ? 'arrived' : 'looked', evidence: { pos: args },
  } }) },
  now: () => time, current: () => true, locate: () => location,
  speak: async ({ args }) => {
    if (!Object.values(dialogue).includes(args.text)) throw Error('unreviewed text');
    return { source: 'adapter', result: { status: 'done', code: 'shown',
      evidence: { shown: args.text, moderation: 'passed' } } };
  },
});
surface.subscribe(listener, { location: () => location, receive: event => events.push(event) });
surface.subscribe('too-far', { location: () => ({ ...location, pos: { x: 100, y: 78, z: 6 } }),
  receive: () => { throw Error('distant recipient'); } });
const result = await surface.executeAssigned(assigned);
process.stdout.write(JSON.stringify({ report: result.report, events }));
