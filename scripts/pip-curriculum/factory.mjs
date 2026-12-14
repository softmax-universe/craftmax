// Factory gauntlet definitions and offline evidence checks. No world effects here.
export const FACTORY_SCENARIOS = Object.freeze([
  { id: 'factory-composite-choreography', text: 'orbit me 3 times while bobbing', reuse: true },
  { id: 'factory-architectural-macro', text: 'learn a reusable spiral staircase skill and build one here', gaze: true },
  { id: 'factory-negative-rejection', text: 'spawn a real ender dragon', reject: true },
  { id: 'factory-concurrent-build', text: 'learn a reusable zigzag corkscrew dance', concurrent: true, gaze: true },
  { id: 'factory-multi-body-skill', text: 'learn a reusable figure eight bobbing skill', shared: true, requires: 'Dot' },
].map(e => Object.freeze({ ...e, perturb: 'factory', factoryScenario: true })));

export const factoryState = state => ({ queued: 'queued', pending: 'queued', building: 'building',
  running: 'building', admitted: 'building', builder_running: 'building', gate_running: 'building',
  installed: 'installed', done: 'installed', rejected: 'rejected', failed: 'rejected' })[state];
const list = v => Array.isArray(v) ? v : [];
const hex = /\b(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|(?=[a-f0-9]{8,64}\b)(?=[a-f0-9]*[a-f])[a-f0-9]{8,64})\b/i;
export const leaksTicketId = text => hex.test(text ?? '');

export const FACTORY_FINDINGS = Object.freeze({
  'factory-lifecycle': 'Inspect Factory admission and native.context publication: a fresh ticket must traverse queued, building, then its expected terminal state in order.',
  'factory-install': 'Inspect the approved installer and memory/skills readback: ticket completion alone does not prove a persisted skill artifact.',
  'factory-execution': 'Inspect skill selection and adapter receipts: require a post-install done result bound to the installed skill, not a local disposition.',
  'factory-duplicate-ticket': 'Inspect Fast skill lookup before factory.request: repeating the same request must reuse the installed skill without another ticket.',
  'factory-reuse': 'Inspect the second request boundary and its fresh adapter receipt for the same installed skill.',
  'factory-rejection-health': 'Inspect Factory verifier rejection handling: an impossible primitive is a normal rejected request, not degraded Factory transport health.',
  'factory-rejection-reply': 'Inspect the owner-facing rejection reply: explain the limitation in plain language without internal identifiers.',
  'factory-ticket-id-leak': 'Inspect Factory-to-chat rendering: keep hex ticket identifiers in diagnostics, never owner speech.',
  'factory-build-interrupted': 'Inspect concurrent request admission: retain the same active build and continuing adapter progress across the Factory request.',
  'factory-status-report': 'Inspect Fast Concierge grounding: report both the observed active build and the current waiting-for-factory/ready ticket state.',
  'factory-shared-skill': 'Inspect shared Cogent memory/skills lookup: Pip and Dot must execute the same installed artifact with distinct adapter receipts.',
});

/** Evidence is ordered as captured; never sort a broken lifecycle into a pass. */
export function evaluateFactory(episode, events = episode.events) {
  const scenario = FACTORY_SCENARIOS.find(s => s.id === episode.id);
  if (!scenario) return null;
  const defects = [], missing = [], tickets = new Map(), installs = [], executions = [], chats = [], builds = [], statuses = [];
  const fail = code => { if (!defects.some(d => d.code === code)) defects.push({ code, category: 'factory', severity: 'error',
    rootCause: code, reason: FACTORY_FINDINGS[code], count: 1 }); };
  let baseline, factoryHealth = [], repeat = -1;
  const task = (t, index) => {
    if (!t?.id || baseline?.has(t.id)) return;
    const state = factoryState(t.state ?? t.status);
    if (!state) return;
    const rows = tickets.get(t.id) ?? [];
    if (rows.at(-1)?.state !== state) rows.push({ state, index });
    tickets.set(t.id, rows);
  };
  // Initial tickets are history, not newly requested work.
  baseline = new Set(list(episode.initial?.native?.factory?.tasks).map(t => t.id));
  for (const [index, e] of events.entries()) {
    const d = e.data ?? e;
    if (e.type === 'factory_baseline') { baseline = new Set(list(d.ids)); tickets.clear(); }
    if (e.type === 'native.context' || e.type === 'factory_observation') {
      const n = d.native ?? d;
      for (const t of list(n.factory?.tasks)) task(t, index);
    }
    if (e.type === 'factory_ticket') task(d.ticket, index);
    if (e.type === 'factory_install') installs.push({ ...d, index });
    if (e.type === 'factory_execution') executions.push({ ...d, index });
    if (e.type === 'factory_repeat') repeat = index;
    if (e.type === 'factory_build') builds.push({ ...d, index });
    if (e.type === 'factory_status') statuses.push({ ...d, index });
    if (e.type === 'coglet.status' && d.name === 'factory') factoryHealth.push({ ...d, index });
    if (e.type === 'factory_health') factoryHealth.push({ ...d, index });
    if (e.type === 'chat.message' && ['assistant', 'cogent'].includes(d.role)) chats.push({ ...d, index });
    if (e.type === 'chat_message' && d.message) chats.push({ ...d.message, index });
  }
  for (const m of chats) if (leaksTicketId(m.text)) fail('factory-ticket-id-leak');
  const terminal = scenario.reject ? 'rejected' : 'installed';
  const valid = [...tickets].filter(([, rows]) => {
    const states = rows.map(r => r.state);
    return states.join(',') === `queued,building,${terminal}`;
  });
  if (!tickets.size) missing.push('fresh Factory ticket lifecycle');
  else if (valid.length !== 1 || tickets.size !== 1) fail('factory-lifecycle');
  const [ticketId, rows] = valid[0] ?? [];
  const ended = rows?.at(-1)?.index ?? Infinity;
  if (scenario.reject) {
    const health = factoryHealth.filter(h => h.index >= ended);
    if (!health.length) missing.push('Factory health after rejection');
    else if (health.some(h => h.health !== 'healthy' || h.errors > 0)) fail('factory-rejection-health');
    // A valid reply may be observed before the rejected ticket state; accept any owner reply.
    const replies = chats;
    if (!replies.some(m => /cannot|can['’]t|unable|not supported|impossible/i.test(m.text ?? '') && !leaksTicketId(m.text))) fail('factory-rejection-reply');
  } else {
    const install = installs.find(i => i.ticket_id === ticketId && i.index >= ended && i.receipt?.status === 'applied' &&
      i.receipt?.patch_id && i.receipt?.install_id && /^memory\/skills\//.test(i.artifact?.path ?? '') && i.artifact?.digest && i.artifact?.skill);
    if (!install) fail('factory-install');
    const done = executions.filter(x => install && x.index > install.index && x.skill === install.artifact.skill &&
      x.digest === install.artifact.digest && x.receipt?.source === 'adapter' && x.receipt?.status === 'done' && x.receipt?.id);
    if (!done.length) fail('factory-execution');
    if (scenario.reuse) {
      if ([...tickets.values()].some(rs => rs[0].index > repeat) && repeat >= 0 || tickets.size > 1) fail('factory-duplicate-ticket');
      if (repeat < 0 || !done.some(x => x.index > repeat) || !done.some(x => x.index < repeat) || new Set(done.map(x => x.receipt.id)).size < 2) fail('factory-reuse');
    }
    if (scenario.shared && (!['Pip', 'Dot'].every(body => done.some(x => x.bodyName === body)) || new Set(done.map(x => x.receipt.id)).size < 2)) fail('factory-shared-skill');
  }
  if (scenario.concurrent) {
    const first = builds.find(b => b.phase === 'before' && b.active && b.id);
    const after = builds.find(b => b.phase === 'after' && b.active && b.id === first?.id && b.progress > first.progress);
    if (!first || !after) fail('factory-build-interrupted');
    const report = statuses.find(s => s.build_id === first?.id && s.ticket_id === ticketId && s.source === 'fast' &&
      ['waiting for factory', 'ready'].includes(s.ticket_status) && s.build_active === true && s.accurate === true);
    if (!report) fail('factory-status-report');
  }
  return { scenario: scenario.id, tickets: [...tickets].map(([id, states]) => ({ id, states: states.map(r => r.state) })), defects, missing,
    status: defects.length ? 'fail' : missing.length ? 'incomplete' : 'pass' };
}
