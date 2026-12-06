// Player inputs, NOT helper mc.* actions. Both backends accept these object arguments.
export const VERBS = Object.freeze(['say', 'whisper', 'lookAt', 'walkTo', 'markRegion',
  'stock', 'logOff', 'logOn', 'clickHelper', 'chooseMenu']);
export function position(p) {
  if (!p || !['x','y','z'].every(k => Number.isFinite(p[k]))) throw new Error('finite x/y/z required');
  return {x:p.x,y:p.y,z:p.z};
}
export function text(s) {
  if (typeof s !== 'string' || !s.trim() || /[\r\n]/.test(s) || s.length > 256)
    throw new Error('text must be one nonempty line, at most 256 characters');
  return s;
}
export function validate(verb, a = {}) {
  if (!VERBS.includes(verb)) throw new Error(`unknown owner verb: ${verb}`);
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('args must be an object');
  if (['say','whisper'].includes(verb)) text(a.text);
  if (verb === 'say' && a.text.startsWith('/')) throw new Error('say is chat, not a fixture command');
  if (verb === 'whisper' && !/^[A-Za-z0-9_]{1,16}$/.test(a.to ?? '')) throw new Error('invalid whisper recipient');
  if (['lookAt','walkTo'].includes(verb)) position(a);
  if (verb === 'markRegion') { position(a.from); position(a.to); }
  if (verb === 'stock') {
    position(a.at);
    if (!/^[a-z0-9_]+$/.test(a.item ?? '') || !Number.isSafeInteger(a.count) || a.count < 1 || a.count > 2304)
      throw new Error('stock requires item and positive integer count <= 2304');
  }
  if (verb === 'clickHelper' && (typeof a.helper !== 'string' || !a.helper)) throw new Error('helper required');
  if (verb === 'chooseMenu' && (typeof a.job !== 'string' || !a.job)) throw new Error('menu job required');
  return a;
}
export function inventoryView(items) {
  const counts = new Map();
  for (const {name,count} of items) counts.set(name,(counts.get(name)??0)+count);
  return [...counts].filter(([,count])=>count>0).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=>({name,count}));
}
export function checkSignal(signal) { signal?.throwIfAborted(); }
