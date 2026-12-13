// Bounded read-only diagnostics. Remembered/proposed is never action authority.
const rows = value => Array.isArray(value) ? value : [];
const pick = (value, keys) => Object.fromEntries(keys.filter(k => value?.[k] !== undefined).map(k => [k,value[k]]));
const compact = value => pick(value,['id','name','kind','fact','bbox','center','floor_y','doorway','materials','built_at','taught_at','complete','distance','gaze']);
import {kbProjection} from './minecraft-kb.mjs';
export function projectMemory({view, worldMemory, buildRegistry, skills = [], requestMemory, ownerProfile, owner:boundOwner, forLog = false} = {}) {
  const body = typeof view?.status?.body === 'string' ? view.status.body : view?.status?.body?.body;
  const metadata = rows(view?.bodies).find(b => b.body === body);
  const states = Array.isArray(view?.state?.bodies) ? view.state.bodies : [view?.state];
  const state = states.find(s => s?.body === body);
  const owner = metadata?.owner?.player;
  const matches = !!owner && (!boundOwner || boundOwner === owner) && (!state?.data?.owner?.player || state.data.owner.player === owner);
  const board = matches ? state?.data?.blackboard ?? (worldMemory?.owner === owner
    ? worldMemory.blackboard(state?.data?.owner?.snapshot) : null) : null;
  const events = matches ? rows(view?.recent_events).filter(e => e.data?.body === body) : [];
  const recalls = events.filter(e => e.type === 'skill.recall').slice(-16).map(e => ({
    ...pick(e.data,['skill','source','status','message_id']),at:e.time,
  }));
  const executions = events.filter(e => e.type === 'action.result').slice(-32).map(e => {
    const receipt = e.data.receipt;
    return {op:e.data.op,at:e.time,message_id:e.data.message_id,
      status:receipt?.source === 'adapter' ? receipt.result?.status ?? 'unconfirmed' : 'unconfirmed'};
  });
  const episodes = (matches ? rows(view?.chat) : []).filter(m => m.body === body).slice(-16).map(m => pick(m,['id','role','text','at','message_id']));
  const remembered = matches ? requestMemory?.snapshot() : null;
  const requests = remembered?.requests ?? episodes.filter(m => m.role === 'user').map(m => ({...m,
    outcomes:executions.filter(e => e.message_id === m.id).map(e => ({op:e.op,status:e.status,at:e.at})),
    replies:episodes.filter(e => e.message_id === m.id && ['assistant','cogent'].includes(e.role)).map(e => e.text)}));
  const exposed = matches ? state?.data?.memory : null;
  const profile = (matches && ownerProfile) || exposed?.profile;
  // Native memory/world registry: recorded by the runtime from adapter build receipts, owner-wide.
  const native = buildRegistry?.projection?.() ?? null, nativeRows = rows(native?.landmarks);
  const windowed = (items,cap) => forLog ? rows(items) : cap > 0 ? rows(items).slice(0,cap) : rows(items).slice(cap);
  return {version:1,read_only:true,body:body ?? null,owner:matches ? owner : null,
    world:{available:!!board || !!native,source:native ? 'Native build registry (memory/world)' : state?.data?.blackboard ? 'Native blackboard' : 'Configured store · not maintained by native runtime',world:board?.world ?? null,
      landmarks:windowed([...rows(board?.pinned),...nativeRows],-32).map(compact),builds:windowed([...rows(board?.recentBuilds),...nativeRows],-10).map(compact),
      updates:rows(native?.updates).slice(-100).map(u => pick(u,['timestamp','at','coglet','action','summary','build_id'])),
      gaze:{selected:board?.landmarks?.selected ?? null,question:board?.landmarks?.question ?? null,
        candidates:rows(board?.landmarks?.candidates).slice(0,3).map(compact)}},
    skills:{available:!!exposed?.skills,learned:windowed(remembered?.skills ?? exposed?.skills?.learned,-32).map(s => pick(s,['id','description','status','verified_at'])),known:windowed(skills,128).map(s => pick(s,['id','version','op','description','category','tags','input_schema','output_schema'])),recalls,executions},
    profile:{available:!!remembered || !!profile,
      preferences:windowed(profile?.preferences,-32).filter(v => typeof v === 'string' || v && typeof v === 'object').map(v => typeof v === 'string' ? v : pick(v,['name','value','text'])),
      rules:windowed(profile?.rules,-32).filter(v => typeof v === 'string' || v && typeof v === 'object').map(v => typeof v === 'string' ? v : pick(v,['name','value','text'])),requests},
    episodes,
    minecraft:kbProjection(),
    note:'Advisory observations only. Installed skills are not verified skills; selections are not successful executions. No retrieval history or inbox database is inferred.'};
}