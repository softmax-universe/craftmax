// Positive projection, not a blacklist of suspicious prose. Unknown fields never
// cross the model boundary, even when nested in positions or remembered jobs.
import {canRead} from '../memory/privacy.js';
const registry = v => typeof v === 'string' && /^[a-z0-9_]+:[a-z0-9_]+$/.test(v) ? v : null;
const point = p => p && ['x','y','z'].every(k => typeof p[k] === 'number' && Number.isFinite(p[k]))
  ? {x:p.x,y:p.y,z:p.z} : null;
const box = b => b ? {min:point(b.min),max:point(b.max)} : null;
const ray = r => r ? {...point(r),block:registry(r.block)} : null;
const params = p => p ? {from:point(p.from),to:point(p.to),block:registry(p.block)} : null;
const statuses = ['running','stopped','done','needs-help'];
export function promptInput(input) {
  const lines = `${input.line}\n${input.clarification?.line ?? ''}`.toLowerCase();
  // These are owner-defined memory aliases, not names discovered on world objects.
  // Include only aliases explicitly used in the authenticated owner's text.
  const named_places = Object.fromEntries(Object.entries(input.named_places ?? {})
    // Check tagged durable records before coordinates lose their privacy tags.
    // Untagged entries are trusted turn-local observations, not persisted facts;
    // legacy memory must be read through memoryForReader first.
    .filter(([,p]) => !p || !['authorId','visibility','plotId','villageId'].some(k => Object.hasOwn(p,k)) || canRead(p,input))
    .filter(([name,p]) => name.length > 0 && name.length <= 80 && lines.includes(name.toLowerCase()) && point(p))
    .map(([name,p]) => [name,point(p)]));
  return {claim:box(input.claim),capabilities:(input.capabilities ?? []).filter(v=>v==='move-block'),
    allowed_blocks:(input.allowed_blocks ?? []).map(registry).filter(Boolean),
    named_places,line:input.line,owner_pos:point(input.owner_pos),looking_at:ray(input.looking_at),region:box(input.region),
    current_job:input.current_job ? {kind:'move-block',status:statuses.includes(input.current_job.status) ? input.current_job.status : 'stopped',params:params(input.current_job.params)} : null,
    clarification:input.clarification ? {line:input.clarification.line,owner_pos:point(input.clarification.owner_pos),looking_at:ray(input.clarification.looking_at)} : null};
}
