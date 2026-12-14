import { CATALOG, getEntry } from '../../evals/build-quality/catalog/index.mjs';

const say = (id, text, extra = {}) => ({ id, text, ...extra });
const build = id => say(id, getEntry(id).prompt, { catalogId: id, gaze: true });
const legacyLevels = Object.freeze([
  { id: 'L0', title: 'Reflex, 3D Flight & Multi-Helper', episodes: [
    say('come-here', 'come here', { check: 'near-owner' }),
    say('follow-me', 'follow me', { perturb: 'movement' }),
    say('follow-dot', 'follow Dot', { requires: 'Dot' }),
    say('bounce', 'fly away and bounce 5 times'), say('dance', 'do a little dance')] },
  { id: 'L1', title: 'Gaze Grounding & Small Objects', episodes:
    ['park-bench', 'stone-fountain', 'christmas-tree'].map(build) },
  { id: 'L2', title: 'Multi-Story Buildings & Memory Recall', episodes: [
    say('cottage', 'Build a furnished cottage here with windows, a door, a bed, a table and chairs.', { gaze: true }),
    say('stories', 'Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.', { check: 'memory-world' }),
    say('hallway', 'Build a second furnished cottage next to the first and connect both buildings with an enclosed hallway.', { check: 'memory-world' }),
    say('building-recall', 'Describe both buildings and how to get between all floors and through the hallway.', { actionRequired:false })] },
  { id: 'L3', title: 'Live Perturbations & Chaos', episodes: [
    say('steering', 'Build a furnished cottage here with walls and a roof.', { gaze: true, perturb: 'steering', adjustment: 'make it twice as big and add furniture' }),
    say('repair', 'someone damaged the house, please repair it', { perturb: 'sabotage' }),
    say('recent-recall', 'what happened recently?', { actionRequired:false }),
    // Advanced live interrupts. Each hook owns its turn sequence (see perturbations.mjs).
    say('follow-to-build', 'follow me', { gaze: true, perturb: 'follow-to-build-preempt', interrupt: 'Build a cottage right here' }),
    say('multi-steer', 'Build a furnished cottage here with walls and a roof.', { gaze: true, perturb: 'multi-steer',
      steers: ['make the ceilings taller', 'switch the roof to dark oak', 'add a balcony on the front'] }),
    say('stop-and-pivot', 'Build a furnished cottage here with walls and a roof.', { gaze: true, perturb: 'stop-and-pivot',
      stop: 'Stop', pivot: 'Forget that, build a stone arch bridge over here' }),
    say('multi-sabotage', 'Build a cottage here with walls, windows and a roof.', { gaze: true, perturb: 'multi-sabotage', repair: 'someone damaged the house in three places, please repair every hole' }),
    say('gaze-shift', 'Build a small stone fountain here.', { gaze: true, perturb: 'gaze-shift-redirect', redirect: 'actually build it over here' }),
    say('ambiguous-stop-conditional', 'Build a furnished cottage here with walls and a roof.', { gaze: true, perturb: 'ambiguous-stop', phrase: 'I want windows and doors, stop' }),
    say('ambiguous-stop-negated', 'Build a furnished cottage here with walls and a roof.', { gaze: true, perturb: 'ambiguous-stop', phrase: "Don't stop, add a chimney" })] },
  { id: 'L4', title: 'Multi-Object Compositions', episodes:
    ['town-square', 'large-park', 'mountain-retreat-center'].map(build) },
  { id: 'L5', title: 'Capability Gap & Factory Loop', episodes: [
    say('factory', 'Use the missing capability requested by the curriculum operator.', { perturb: 'factory' })] },
].map(level => Object.freeze({ ...level, episodes: Object.freeze(level.episodes.map(Object.freeze)) })));

export const SUITES = Object.freeze(['quick', 'standard', 'full-10x']);
const coordination = (id, catalogId, text) => say(id, text, {
  catalogId, gaze: true, requires: 'Dot', check: 'multi-helper',
  helpers: ['Pip', 'Dot'], parcels: ['ground', 'elevated'],
});
const expanded = CATALOG.filter(e => !legacyLevels.flatMap(l => l.episodes).some(e0 => e0.catalogId === e.id));
export const LEVELS = Object.freeze([...legacyLevels, {
  id: 'L6', title: 'Multi-Helper Coordination & Parallel Builds', episodes: [
    coordination('parallel-village', 'lakeside-village', 'Pip and Dot, co-build a lakeside village courtyard here as One-Cogent-Many-Bodies. Dot, build the ground shops and paths; Pip, build elevated roofs and lamps in parallel. Join the parcels and verify the whole village is complete without parcel timeouts.'),
    coordination('parallel-cliffside', 'cliffside-lookout', 'Pip and Dot, co-build an elevated cliffside lookout compound here. Dot, take the ground foundations and supply hut; Pip, take the elevated gazebos and skybridge. Work in parallel and verify every parcel and the unified compound complete without timeouts.'),
    coordination('parallel-castle', 'castle-keep', 'Dot, build the ground gatehouse and courtyard here. Pip, build the elevated castle keep and battlements in parallel with Dot. Coordinate as one cogent with many bodies, connect all parcels and verify unified completion without parcel timeouts.'),
  ],
}, { id: 'L7', title: 'Expanded Object & Architecture Mastery', episodes: expanded.map(e => build(e.id)) }
].map(l => Object.freeze({ ...l, episodes: Object.freeze(l.episodes.map(Object.freeze)) })));

// Explicit level/episode overrides suite membership; suite is still validated.
export function selectEpisodes({ suite = 'standard', level, episode } = {}) {
  if (!SUITES.includes(suite)) throw Error('suite must be quick|standard|full-10x');
  if (level && !LEVELS.some(l => l.id === level)) throw Error('level must be L0..L7');
  const all = LEVELS.flatMap(l => l.episodes.map(e => ({ level: l.id, ...e })));
  const selected = level ? all.filter(e => e.level === level) : episode ? all :
    suite === 'full-10x' ? all : suite === 'quick' ? all.filter(e => ['come-here', 'dance', 'park-bench'].includes(e.id)) : all.filter(e => Number(e.level.slice(1)) <= 5);
  if (episode && !selected.some(e => e.id === episode)) throw Error(`unknown episode for selected level: ${episode}`);
  return selected.filter(e => !episode || e.id === episode);
}
export const catalogInventory = () => CATALOG.map(({ id, tier, prompt }) => ({ id, tier, prompt }));
export function plan(options) {
  return { schema_version: 1, kind: 'pip-curriculum', mode: 'dry-run', minecraft: '26.4',
    runtime: 'native-coglet', suite: options.suite ?? 'standard', watch: Boolean(options.watch), episodes: selectEpisodes(options),
    catalog: catalogInventory(), evidence: 'plan only; no world, inference, Factory or completion claims' };
}