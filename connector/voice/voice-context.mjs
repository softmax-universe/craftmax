// Stage 1 of the Wispr-style voice pipeline: a compact, live "what is going on" dictionary.
// The same context biases ASR (Realtime `session.update` / WAV `prompt`) and grounds the transcript cleaner.
// Pure and synchronous: it must never block opening a voice turn.
export const BUILD_VOCABULARY = Object.freeze([
  'oak planks', 'spruce planks', 'stone bricks', 'cobblestone', 'deepslate', 'glass panes', 'redstone', 'pistons', 'hopper',
  'torches', 'ceilings', 'taller ceiling', 'stories', 'floors', 'walls', 'roof', 'doorway', 'staircase',
  '5 by 5', '10 by 10', 'blocks deep', 'blocks wide', 'blocks tall', 'dig a hole', 'build', 'clear', 'follow me',
]);
const ASR_PROMPT_MAX = 900, SCENE_MAX = 1400, TERM_MAX = 48;
const clip = (value, max) => {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]+/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
};
const unique = list => [...new Set(list.filter(Boolean))];
const helperName = name => clip(typeof name === 'string' ? name.replace(/^\[AI\]\s*/i, '') : '', 32);
const turnText = turn => typeof turn === 'string' ? turn : turn?.text;

/**
 * @param {object} live - live Flightdeck state: `helpers` (names or {name}), `goal` (string|{title}),
 *   `history` (recent chat turns, last 2 used), `gaze` (block/entity name), `builds` (remembered build names or {name}).
 * @returns {{asr_prompt:string, scene:string, terms:string[], helpers:string[], goal:string, history:string[], gaze:string, builds:string[]}}
 */
export function buildVoiceContext({ helpers = [], goal, history = [], gaze, builds = [], vocabulary = BUILD_VOCABULARY } = {}) {
  const names = unique((Array.isArray(helpers) ? helpers : []).map(h => helperName(typeof h === 'string' ? h : h?.name))).slice(0, 8);
  const goalText = clip(typeof goal === 'string' ? goal : goal?.title, 120);
  const turns = (Array.isArray(history) ? history : []).map(turnText).map(t => clip(t, 100)).filter(Boolean).slice(-2);
  const gazeText = clip(typeof gaze === 'string' ? gaze : gaze?.block ?? gaze?.name ?? gaze?.type, 48);
  const buildNames = unique((Array.isArray(builds) ? builds : []).map(b => clip(typeof b === 'string' ? b : b?.name, TERM_MAX))).slice(-8);
  const terms = unique([...names, ...buildNames, gazeText, ...vocabulary.map(v => clip(v, TERM_MAX))]);
  const parts = [];
  if (names.length) parts.push(`Helpers: ${names.join(', ')}.`);
  if (goalText) parts.push(`Current goal: ${goalText}.`);
  if (turns.length) parts.push(`Recent chat: ${turns.join(' / ')}.`);
  if (gazeText) parts.push(`Looking at: ${gazeText}.`);
  if (buildNames.length) parts.push(`Remembered builds: ${buildNames.join(', ')}.`);
  const scene = clip(parts.join('\n'), SCENE_MAX).replace(/…$/, '');
  // ASR prompts bias spelling/vocabulary: lead with scene-specific terms so truncation drops generic words first.
  let asr = `Minecraft voice command to a helper. ${[...names, gazeText, ...buildNames].filter(Boolean).length ? 'Names: ' + unique([...names, gazeText, ...buildNames]).join(', ') + '. ' : ''}`
    + (goalText ? `Goal: ${goalText}. ` : '') + (turns.length ? `Recent: ${turns.join(' / ')}. ` : '') + `Vocabulary: ${vocabulary.join(', ')}.`;
  if (asr.length > ASR_PROMPT_MAX) asr = asr.slice(0, ASR_PROMPT_MAX).replace(/[,\s]+\S*$/, '') + '.';
  return { asr_prompt: asr, scene, terms, helpers: names, goal: goalText, history: turns, gaze: gazeText, builds: buildNames };
}
