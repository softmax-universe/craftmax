// Deterministic mock planner for CI. It answers the native planner schema from the owner intent,
// never from regex over player-facing text in product code: this lives only in the test harness.
const cell = p => ({ x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) });
const act = (skill, args, reply = '', thought = null) => ({ thought, reply, action: { skill, args_json: JSON.stringify(args) } });

export function houseSteps(world, size = 5) {
  const o = cell(world.owner), x = o.x + 6, z = o.z - 2, y = world.ground + 1, x2 = x + size - 1, z2 = z + size - 1;
  return [
    ['fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:oak_planks' }],
    ['fill_area', { x, y: y + 1, z, x2, y2: y + 3, z2: z, block: 'minecraft:stone_bricks' }],
    ['fill_area', { x, y: y + 1, z: z2, x2, y2: y + 3, z2, block: 'minecraft:stone_bricks' }],
    ['fill_area', { x, y: y + 1, z: z + 1, x2: x, y2: y + 3, z2: z2 - 1, block: 'minecraft:stone_bricks' }],
    ['fill_area', { x: x2, y: y + 1, z: z + 1, x2, y2: y + 3, z2: z2 - 1, block: 'minecraft:stone_bricks' }],
  ];
}

export function mockPlanner(world) {
  const turns = new Map(); // correlation root -> remaining steps
  let queue = [];
  const calls = [];
  return { calls, async dispatch(message) {
    const prompt = JSON.parse(message.payload.prompt);
    calls.push(prompt);
    const reply = decision => ({ kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: decision } });
    if (prompt.result || prompt.source) { // body receipt for the previous action
      if (queue.length) { const [skill, args] = queue.shift(); return reply(act(skill, args, '', 'next build step')); }
      const text = prompt.result?.code === 'area_filled' ? 'Your house is built.' : prompt.result?.status === 'done' ? "I'm here." : 'That did not work.';
      return reply({ thought: 'done', reply: text, action: null });
    }
    const intent = String(prompt.intent ?? '').toLowerCase();
    if (/come here/.test(intent)) return reply(act('come', {}, 'On my way.'));
    if (/follow me/.test(intent)) return reply(act('follow', { seconds: 30, dist: 3 }, 'Following you.'));
    if (/build/.test(intent)) {
      queue = houseSteps(world); const [skill, args] = queue.shift();
      return reply(act(skill, args, 'Building a stone brick house with an oak floor.', 'build house'));
    }
    if (/what happened|recent/.test(intent)) {
      const entries = prompt.recent_timeline?.entries ?? [];
      const text = entries.length ? 'Recently: ' + entries.slice(-5).map(e => e.text).join('; ') : 'I do not remember anything yet.';
      return reply({ thought: 'recall', reply: text.slice(0, 900), action: null });
    }
    return reply({ thought: null, reply: 'Okay.', action: null });
  } };
}
