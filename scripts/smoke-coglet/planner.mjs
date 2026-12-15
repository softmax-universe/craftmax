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
    if (message.payload.purpose === 'native-fast-concierge') { // core Fast router: route every request to Slow
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
        face_reply: { kind: 'ack', text: 'On it.' }, route_slow: { mode: 'start', intent: prompt.request.intent, context_hint: '' } } } };
    }
    calls.push(prompt);
    // Match the native planner contract: completion requires an explicit disposition.
    const reply = decision => ({ kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: { disposition: decision.action ? 'needs_help' : 'done', ...decision } } });
    const raw = prompt.adapter_receipts_json ?? [], receipts = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    if (process.env.SMOKE_DEBUG) console.error('PLANNER', JSON.stringify({ intent: prompt.owner_request, receipts }).slice(0, 600));
    // Round 1 may retain superseded world evidence from earlier requests. It
    // cannot consume the new request's queue or prove that request complete.
    if (prompt.round === 1) queue = [];
    if (prompt.round !== 1 && receipts.length) { // receipts after this request's first action
      const last = receipts[receipts.length - 1], result = last.result ?? last;
      if (queue.length) { const [skill, args] = queue.shift(); return reply(act(skill, args, '', 'next build step')); }
      const text = JSON.stringify(result).includes('area_filled') ? 'Your house is built.' : JSON.stringify(result).includes('done') ? "I'm here." : 'That did not work.';
      return reply({ thought: 'done', reply: text, action: null });
    }
    const intent = String(prompt.owner_request ?? '').toLowerCase();
    if (/come here/.test(intent)) return reply(act('come', {}, ''));
    if (/follow me/.test(intent)) return reply(act('follow', { seconds: 30, dist: 3 }, ''));
    if (/build/.test(intent)) {
      queue = /(?:2|two) houses/.test(intent)
        ? [0, 12].flatMap(dx => houseSteps({ ...world, owner: { ...world.owner, x: world.owner.x + dx } }))
        : houseSteps(world);
      const [skill, args] = queue.shift();
      return reply(act(skill, args, '', 'build house'));
    }
    if (/what happened|recent/.test(intent)) { // recall from the actions the world really saw (deterministic stand-in for the LLM)
      const seen = new Set(world.ops.map(o => o.op)), said = [];
      if (seen.has('mc.goto')) said.push('I walked over to you');
      if (seen.has('mc.fill_area') || seen.has('mc.place')) said.push(`I built a house, ${world.count('minecraft:stone_bricks')} stone brick and ${world.count('minecraft:oak_planks')} oak plank blocks`);
      if (seen.has('mc.follow')) said.push('I followed you');
      return reply({ thought: 'recall', reply: said.length ? 'Recently ' + said.join(' and ') + '.' : 'I do not remember anything yet.', action: null });
    }
    return reply({ thought: null, reply: 'Okay.', action: null });
  } };
}
