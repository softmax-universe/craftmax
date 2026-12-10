// App-only memory tools; never add fields or authority to the Minecraft wire.
export const landmarkSchema={type:'object',additionalProperties:false,required:['name'],properties:{
  name:{type:'string',minLength:1,maxLength:80,description:'Visual structure name, e.g. grey horse statue; not a mob.'},
  kind:{type:'string',minLength:1,maxLength:80}}};
export const memoryGuide='World-Memory Blackboard in mc_state data.blackboard is compact advisory context beside data.owner and its native snapshot. Check landmarks.selected/candidates first for deictic requests like "this horse": a remembered statue is a structure, not a horse mob. If landmarks.question is set, ask that short visual-name question rather than demanding corner coordinates. Native-target outranks estimated gaze, then proximity. Estimates and remembered bounds are not fresh visibility or permission to modify: confirm current cells, claim and protected floor before destructive work. Name builds with optional envelope landmark:{name,kind}; names describe, never change execution. When the owner explicitly teaches "Remember this is the plaza", call mc_remember with name and fact; at:"here" records the current owner cell and at:"gaze" the native targeted block. Do not infer teaching or action authority from remembered facts.';
export const rememberActuator={name:'mc_remember',description:'Remember an explicitly owner-taught named place/fact in this host-pinned world. Local memory only; no Minecraft action, chat or fresh observation. Do not call without an explicit teaching request.',args:{type:'object',additionalProperties:false,required:['body','name','fact'],properties:{
  body:{type:'string',minLength:1,maxLength:72},name:{type:'string',minLength:1,maxLength:80},fact:{type:'string',minLength:1,maxLength:80},at:{enum:['here','gaze']}}}};
export function namedActionSchema(schema) {
  const copy=structuredClone(schema);
  if(copy.anyOf)for(const branch of copy.anyOf)branch.properties.landmark=structuredClone(landmarkSchema);
  else copy.properties.landmark=structuredClone(landmarkSchema);
  return copy;
}
export function takeLandmark(envelope) {
  const {landmark,...action}=envelope;
  if(landmark!==undefined&&(!landmark||typeof landmark!=='object'||Array.isArray(landmark)||Object.keys(landmark).some(k=>!['name','kind'].includes(k))||
    typeof landmark.name!=='string'||!landmark.name.trim()||landmark.name.length>80||/[\x00-\x1f\x7f]/.test(landmark.name)||
    landmark.kind!==undefined&&(typeof landmark.kind!=='string'||!landmark.kind.trim()||landmark.kind.length>80||/[\x00-\x1f\x7f]/.test(landmark.kind))))throw Object.assign(Error('invalid'),{code:'invalid'});
  return {action,landmark};
}
export const blackboardSchema={type:'object',description:'App-only remembered context, not a native observation, permission, or fresh world proof.',
  required:['world','advisory','recentBuilds','pinned','landmarks'],properties:{world:{type:'string'},advisory:{type:'string'},
    recentBuilds:{type:'array',maxItems:10,items:{type:'object'}},pinned:{type:'array',maxItems:32,items:{type:'object'}},landmarks:{type:'object'}}};
function pinned(bridge,memory,body) {
  return body===bridge.chatBody&&bridge.chatOwner===memory.owner&&bridge.owners.get(body)===memory.owner&&bridge.connector.routes.has(body);
}
export function buildLandmarkOutcome(bridge,memory,e) {
  // The host captured this owner at job admission; cells already passed the
  // controller's original route/lease and receipt guards. Keep honest partial
  // history even when disconnect/Stop retired the route before job settlement.
  if(!memory||e.body!==bridge.chatBody||bridge.chatOwner!==memory.owner||e.owner!==memory.owner)return;
  try {
    if(memory.register({id:e.id,name:e.landmark?.name??'built structure',kind:e.landmark?.kind??'structure',cells:e.cells,complete:e.complete}))bridge.refreshBlackboard();
  } catch {bridge.emit('status',{state:'world-memory-write-failed'});}
}
export function remember(bridge,memory,p) {
  const fail=code=>{throw Object.assign(Error(code),{code});};
  if(!memory)fail('not_found');
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['body','name','fact','at'].includes(k))||
    !['name','fact'].every(k=>typeof p[k]==='string'&&p[k].trim()&&p[k].length<=80&&!/[\x00-\x1f\x7f]/.test(p[k]))||
    p.at!==undefined&&!['here','gaze'].includes(p.at))fail('invalid');
  if(!pinned(bridge,memory,p.body))fail('not_found');
  const owner=bridge.states.get(p.body)?.data?.owner;
  if(owner?.player!==memory.owner)fail('not_found');
  const position=p.at==='here'?(owner.snapshot?.pos??owner.pos):p.at==='gaze'?owner.snapshot?.looking_at:undefined;
  if(p.at&&owner.online!==true)fail('unavailable');
  if(p.at&&(!position||!['x','y','z'].every(k=>Number.isFinite(position[k]))))fail('unavailable');
  const at=position?Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(position[k])])):undefined;
  let entry;
  try {entry=memory.remember({name:p.name,fact:p.fact,at});}
  catch {bridge.emit('status',{state:'world-memory-write-failed'});fail('memory_unavailable');}
  bridge.refreshBlackboard();
  return {source:'local',code:'remembered',entry};
}
export function bindWorldMemory(bridge,memory) {
  if(!memory)return ()=>{};
  if(!bridge.chatBody||bridge.chatOwner!==memory.owner)throw Error('World-Memory requires pinned owner/body');
  const listener=e=>{
    const route=bridge.connector.routes.get(e.body);
    if(e.body!==bridge.chatBody||bridge.owners.get(e.body)!==memory.owner||route?.server!==e.server||route?.generation!==e.generation)return;
    try {if(memory.observe(e))bridge.refreshBlackboard();}
    catch {bridge.emit('status',{state:'world-memory-write-failed'});}
  };
  bridge.connector.on('landmark-outcome',listener);
  return ()=>bridge.connector.off('landmark-outcome',listener);
}
