import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const schemaDir = new URL('./schema/', import.meta.url);
const fail = (where, message) => { throw new Error(`${where}: ${message}`); };
const own = (object, key) => Object.hasOwn(object, key);

// A deliberately small, local-only interpreter for the keywords used by these
// schemas, not a general JSON Schema implementation. No network or dependencies.
export function validateStructure(value, filename, where = filename) {
  const cache = new Map();
  function load(name) {
    if (!/^[a-z]+\.json$/.test(name)) fail(where, `non-local schema ${name}`);
    if (!cache.has(name)) cache.set(name, JSON.parse(readFileSync(new URL(name, schemaDir), 'utf8')));
    return cache.get(name);
  }
  function check(v, s, file, path) {
    if (s.$ref) {
      const [name, fragment] = s.$ref.split('#');
      const targetFile = name || file;
      let target = load(targetFile);
      if (fragment) for (const part of fragment.slice(1).split('/')) target = target[part];
      return check(v, target, targetFile, path);
    }
    if (s.oneOf) {
      let matches = 0;
      for (const branch of s.oneOf) {
        try { check(v, branch, file, path); matches++; } catch { /* Try the other shape. */ }
      }
      if (matches !== 1) fail(path, 'must match exactly one allowed shape');
    }
    if (own(s, 'const') && v !== s.const) fail(path, `expected ${JSON.stringify(s.const)}`);
    if (s.enum && !s.enum.includes(v)) fail(path, `expected one of ${s.enum.join(', ')}`);
    const types = {
      object: v !== null && typeof v === 'object' && !Array.isArray(v),
      array: Array.isArray(v), string: typeof v === 'string', integer: Number.isSafeInteger(v),
    };
    if (s.type && !types[s.type]) fail(path, `expected ${s.type}`);
    if (s.type === 'object') {
      for (const key of s.required || []) if (!own(v, key)) fail(path, `missing ${key}`);
      for (const key of Object.keys(v)) {
        if (!own(s.properties, key)) {
          if (s.additionalProperties === false) fail(path, `unknown field ${key}`);
        } else check(v[key], s.properties[key], file, `${path}.${key}`);
      }
    }
    if (s.type === 'array') {
      if (v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) fail(path, 'array length out of bounds');
      v.forEach((item, index) => check(item, s.items, file, `${path}[${index}]`));
    }
    if (s.type === 'string') {
      const length = [...v].length;
      if (length < (s.minLength ?? 0) || length > (s.maxLength ?? Infinity)) fail(path, 'string length out of bounds');
      if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) fail(path, `does not match ${s.pattern}`);
    }
    if (s.type === 'integer' && (v < (s.minimum ?? -Infinity) || v > (s.maximum ?? Infinity))) fail(path, 'integer out of bounds');
  }
  check(value, load(filename), filename, where);
  return value;
}

// Directions in pack prose use only the canonical sentence below. The wider
// vocabulary is rejected, not guessed at: this is not natural-language inference.
const directional = /\b(north\w*|south\w*|east\w*|west\w*|above|below|upstairs|downstairs|left|right|ahead|behind|forward|backward\w*|towards?|across|opposite|uphill|downhill|upstream|downstream|n|s|e|w|ne|nw|se|sw)\b/i;
export function isDirectionalText(text) { return directional.test(text); }
export function directionText(fact, places) {
  return `${places.get(fact.to).name} is ${fact.direction} of ${places.get(fact.from).name}.`;
}

export function validatePack(dir) {
  const files = {};
  for (const name of ['villagers', 'places', 'quests']) {
    const filename = `${name}.json`;
    let parsed;
    try { parsed = JSON.parse(readFileSync(resolve(dir, filename), 'utf8')); }
    catch (error) { fail(filename, error.message); }
    validateStructure(parsed, filename);
    files[name] = parsed;
  }
  const facts = new Map();
  const add = (fact, source) => {
    if (!/^[a-z][a-z0-9_.-]{0,95}$/.test(fact.id)) fail(source, `invalid fact id ${fact.id}`);
    if (facts.has(fact.id)) fail(fact.id, `duplicate id in ${source} (already in ${facts.get(fact.id).source})`);
    facts.set(fact.id, { ...fact, source });
  };
  const places = new Map(files.places.places.map(p => [p.id, p]));
  const villagers = new Map(files.villagers.villagers.map(v => [v.id, v]));
  const directions = new Map(files.places.directions.map(d => [d.id, d]));
  for (const p of files.places.places) add(p, 'places.json');
  const names = new Set();
  for (const p of places.values()) {
    if (names.has(p.name.toLowerCase())) fail(p.id, `ambiguous place name ${p.name}`);
    names.add(p.name.toLowerCase());
  }
  for (const d of files.places.directions) add(d, 'places.json');
  for (const v of files.villagers.villagers) { add(v, 'villagers.json'); add(v.scripted_line, 'villagers.json'); }
  for (const q of files.quests.quests) {
    add(q, 'quests.json');
    for (const state of q.states) { add(state, 'quests.json'); add(state.hint, 'quests.json'); }
  }
  // Markdown is intentionally not arbitrary: one title, then stable-ID headings
  // each followed by one short approved paragraph. These paragraphs are facts.
  let lore;
  try { lore = readFileSync(resolve(dir, 'lore.md'), 'utf8').trim(); }
  catch (error) { fail('lore.md', error.message); }
  const blocks = lore.split(/\n\s*\n/);
  if (!/^# [^\n]+$/.test(blocks.shift() || '') || !blocks.length || blocks.length % 2) fail('lore.md', 'expected title and ## id / paragraph pairs');
  for (let i = 0; i < blocks.length; i += 2) {
    const match = /^## ([a-z][a-z0-9_.-]{0,95})$/.exec(blocks[i]);
    if (!match) fail('lore.md', `invalid fact heading ${blocks[i]}`);
    const text = blocks[i + 1];
    if (text.length > 1000 || /[\r\n]/.test(text) || directional.test(text)) fail(match[1], 'lore must be one short non-directional paragraph');
    add({ id: match[1], text }, 'lore.md');
  }
  const requireRef = (id, collection, owner, kind) => {
    if (!collection.has(id)) fail(owner, `unresolved ${kind} ${id}`);
    return collection.get(id);
  };
  for (const v of villagers.values()) requireRef(v.place, places, v.id, 'place');
  const orientation = (a, b) => {
    const x = Math.sign(b.x - a.x), z = Math.sign(b.z - a.z);
    if (!x && !z) return b.y > a.y ? 'above' : b.y < a.y ? 'below' : null;
    return `${z < 0 ? 'north' : z > 0 ? 'south' : ''}${x < 0 ? 'west' : x > 0 ? 'east' : ''}`;
  };
  for (const d of directions.values()) {
    const from = requireRef(d.from, places, d.id, 'direction endpoint');
    const to = requireRef(d.to, places, d.id, 'direction endpoint');
    if (orientation(from.pos, to.pos) !== d.direction) fail(d.id, `direction ${d.direction} contradicts positions of ${d.from} and ${d.to}`);
  }
  const checkLine = (line, role) => {
    if (new Set(line.fact_ids).size !== line.fact_ids.length) fail(line.id, 'duplicate citation');
    for (const id of line.fact_ids) requireRef(id, facts, line.id, 'fact citation');
    if (!line.fact_ids.length && line.text !== `I am the ${role}.`) fail(line.id, 'uncited line must be role-limited small talk');
    if (directional.test(line.text)) {
      const supported = line.fact_ids.some(id => directions.has(id) && line.text === directionText(directions.get(id), places));
      if (!supported) fail(line.id, 'direction must cite its supporting places.json fact and use its exact canonical sentence');
    }
  };
  for (const v of villagers.values()) checkLine(v.scripted_line, v.role);
  for (const q of files.quests.quests) {
    requireRef(q.giver, villagers, q.id, 'quest giver');
    const states = new Map(q.states.map(s => [s.id, s]));
    requireRef(q.initial_state, states, q.id, 'initial quest state');
    for (const state of q.states) {
      if (new Set(state.next).size !== state.next.length) fail(state.id, 'duplicate next state');
      for (const id of state.next) requireRef(id, states, state.id, 'next quest state');
      if (!state.hint.fact_ids.includes(state.id)) fail(state.hint.id, `hint must cite its quest state ${state.id}`);
      checkLine(state.hint);
    }
  }
  return { ...files, facts, places, directions, villagers };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) {
    console.error(`Usage: node ${fileURLToPath(import.meta.url)} <pack-dir>`);
    process.exitCode = 2;
  } else {
    try {
      const pack = validatePack(process.argv[2]);
      console.log(`Valid pack: ${pack.facts.size} facts, ${pack.villagers.size} villagers, ${pack.places.size} places, ${pack.quests.quests.length} quests`);
    } catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
