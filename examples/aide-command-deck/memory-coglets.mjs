// Distinct read-only host Memory interfaces. They introspect existing sources;
// they do not install Wasm guests or grant recall/write/action authority.
export const memoryCoglets = Object.freeze([
  {name:'memory/timeline',title:'Recent Timeline',key:'memory/timeline',capabilities:'Inspect bounded recent observations, actions and chat'},
  {name:'memory/skills',title:'Skill Library',key:'skills',capabilities:'Inspect installed skills, learned records, planner selections and adapter receipts'},
  {name:'memory/world',title:'Build History & World-Memory',key:'world',capabilities:'Inspect remembered builds, landmarks, materials, bounds and gaze'},
  {name:'memory/minecraft',title:'Minecraft KB',key:'minecraft',capabilities:'Inspect curated Java 1.21.8 planning reference; never action authority'},
  {name:'memory/profile',title:'User Profile & Requests',key:'profile',capabilities:'Inspect exposed preferences, standing rules and observed requests'},
]);
export function memoryCogletStatuses(memory) {
  return memoryCoglets.map(c => ({name:c.name,title:c.title,class:'Memory',
    health:'projected',status:'active',state:'Read-only host projection (not a Wasm guest)',capabilities:c.capabilities,
    available:c.key === 'memory/timeline' ? Object.keys(memory?.[c.key] ?? {}).length > 0 : c.key === 'skills' ? !!memory?.skills?.known?.length : memory?.[c.key]?.available === true}));
}
