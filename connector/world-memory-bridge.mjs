// App-only memory tools; never add fields or authority to the Minecraft wire.
export const landmarkSchema={type:'object',additionalProperties:false,required:['name'],properties:{
  name:{type:'string',minLength:1,maxLength:80,description:'Visual structure name, e.g. grey horse statue; not a mob.'},
  kind:{type:'string',minLength:1,maxLength:80}}};
export const memoryGuide='World-Memory Blackboard in mc_state is compact advisory context beside the native OwnerSnapshot. Check landmarks.selected/candidates first for deictic requests like "this horse": a remembered statue is a structure, not a horse mob. If landmarks.question is set, ask that short visual-name question rather than demanding corner coordinates. Native-target outranks estimated gaze, then proximity. Estimates and remembered bounds are not fresh visibility or permission to modify: confirm current cells, claim and protected floor before destructive work. Name builds with optional envelope landmark:{name,kind}; names describe, never change execution. When the owner explicitly teaches "Remember this is the plaza", call mc_remember with name and fact; at:"here" records the current owner cell and at:"gaze" the native targeted block. Do not infer teaching or action authority from remembered facts.';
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
