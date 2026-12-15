const baselineOps = ['mc.goto', 'mc.query', 'mc.dig', 'mc.place', 'mc.give', 'mc.stop', 'mc.follow'];
const ops = new Set([...baselineOps, 'mc.fill_area', 'mc.clear_area', 'mc.blueprint']);
const kbOps = new Map([['kb.search','kb_search'],['kb.read','kb_read']]);
const actorSkills = ['level_area','build_plan','follow_owner'];
const planningSkills = ['expand_build_brief','compose_site_plan','refine_build_details'];
const skills = ['request_capability','factory_ticket','come',...Array.from(ops,op=>op.slice(3)),...planningSkills,...actorSkills,...kbOps.values()];
const maxArgsBytes = 4096, MAX_BATCH = 32;
const STEP_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['skill', 'args_json'],
  properties: { skill: { type: 'string', enum: skills }, args_json: { type: 'string', maxLength: maxArgsBytes } },
};
export const NATIVE_DECISION_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['action', 'disposition'],
  properties: {
    goal_title: { description: 'Clear synthesized goal retaining original quantities and grounded target details; never a raw confirmation.', anyOf: [{ type: 'string', minLength: 1, maxLength: 240 }, { type: 'null' }] },
    thought: { description: 'Brief operational status including receipt-confirmed k/N progress for multi-part requests, without detailed reasoning.', anyOf: [{ type: 'string', minLength: 1, maxLength: 160 }, { type: 'null' }] },
    reply: { description: 'Explicit owner-facing speech, or null for silent steps.', anyOf: [{ type: 'string', maxLength: 1024 }, { type: 'null' }] },
    disposition: { type: 'string', enum: ['done', 'needs_help'] },
    action: { anyOf: [{ type: 'null' }, STEP_SCHEMA] },
    // Bounded sequential batch run by the Fast Loop without a planner call per step.
    build_brief: { description: 'Optional inline advisory build summary; never grants world authority.', anyOf: [{ type: 'string', minLength: 1, maxLength: 2048 }, { type: 'null' }] },
    actions: { description: 'Up to 32 grounded steps run in order; null when using action.',
      anyOf: [{ type: 'null' }, { type: 'array', maxItems: MAX_BATCH, items: STEP_SCHEMA }] },
  },
});
export function decisionSchema(advertisedOps, learned = []) {
  const allowed = advertisedOps ?? baselineOps;
  const available = skills.filter(skill => ['request_capability', 'factory_ticket'].includes(skill) || planningSkills.includes(skill) || (skill === 'level_area' && ['mc.clear_area','mc.fill_area'].every(op => allowed.includes(op))) || (skill === 'build_plan' && ['mc.place', 'mc.fill_area', 'mc.blueprint'].some(op => allowed.includes(op))) || (skill === 'follow_owner' && allowed.includes('mc.follow')) || [...kbOps.values()].includes(skill) || allowed.includes(skill === 'come' ? 'mc.goto' : 'mc.' + skill));
  const schema = structuredClone(NATIVE_DECISION_SCHEMA);
  const [noAction, action] = schema.properties.action.anyOf;
  if (available.length) {
    action.properties.skill.enum = [...available,...learned.map(s => s.id)];
    const physical = [...available.filter(skill => !planningSkills.includes(skill)),...learned.map(s => s.id)];
    if (physical.length) {
      // structuredClone preserves the shared STEP_SCHEMA alias; split it before narrowing.
      schema.properties.actions.anyOf[1].items = structuredClone(action);
      schema.properties.actions.anyOf[1].items.properties.skill.enum = physical;
    }
    else schema.properties.actions = { type: 'null' };
  } else {
    schema.properties.action = noAction;
    delete schema.properties.actions;
  }
  return schema;
}
