// Fixed request-specific generation fixture: no model, credentials or host IO.
// A live provider can replace this hook; the sandbox/simulator/publication remain Coglet's.
export const recallRequest = 'go to 2 78 0';
export const novelRequest = 'visit both demo markers';
export const gapRequest = 'gather wood 1';
export const source = `export default {
  id: 'demo-marker-tour', description: 'Visit two nearby markers using terminal receipts',
  requiredOps: ['mc.goto'], phrases: ['visit both demo markers'],
  step(obs, mem) {
    if (obs.act && obs.act.status !== 'done') return {failed:'marker arrival failed'};
    if (!mem.first) { mem.first = true; return {act:{kind:'goto',x:4,y:78,z:0,r:1,tag:'first'}}; }
    if (!mem.second) { mem.second = true; return {act:{kind:'goto',x:0,y:78,z:2,r:1,tag:'second'}}; }
    if (obs.act && obs.act.code === 'arrived') return {done:true};
    return {failed:'missing terminal arrival'};
  }
};`;
export function renderChat(raw) {
  // Never put URLs, wire diagnostic names or unbounded player/model prose in chat.
  // The alias is a reversible local lookup key returned by the ticket adapter.
  const alias = /ticket (factory-[a-p]+)/.exec(raw)?.[1];
  if (raw.includes('capability ready') && alias) return `Minecraft Factory ticket ${alias} is ready. Please ask again.`;
  if (raw.includes('Factory ticket') && alias) return `Minecraft Factory ticket ${alias} is pending.`;
  if (/^Minecraft [a-z-]+: done$/.test(raw)) return 'The Minecraft demo task is done.';
  throw new Error('unrecognized policy chat; no arbitrary prose is admitted');
}
export function ticketAlias(id) {
  // Hex UUID -> letters only, avoiding accidental phone/link-like identifiers.
  if (!/^[0-9a-f-]+$/.test(id)) throw new Error('demo file sink must return a UUID');
  return 'factory-' + id.replaceAll('-', '').replace(/[0-9a-f]/g, c => String.fromCharCode(97 + parseInt(c, 16)));
}
