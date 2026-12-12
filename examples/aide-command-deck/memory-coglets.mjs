// Distinct read-only host Memory interfaces. They introspect existing sources;
// they do not install Wasm guests or grant recall/write/action authority.
import {KB_COGLET} from './minecraft-kb.mjs';
export const memoryCoglets = Object.freeze([
  {name:'memory/timeline',title:'Recent Timeline',key:'memory/timeline',capabilities:'Inspect bounded recent observations, actions and chat'},
  {name:'memory/skills',title:'Skill Library',key:'skills',capabilities:'Inspect installed skills, learned records, planner selections and adapter receipts'},
  {name:KB_COGLET,title:'Minecraft KB',key:'minecraft',capabilities:'Offline Minecraft 26.4 reference: block ids and state properties, recipes, mechanics and building palettes (Slow Loop kb_search / kb_read)'},
  {name:'memory/world',title:'Build History & World-Memory',key:'world',capabilities:'Inspect remembered builds, landmarks, materials, bounds and gaze'},
  {name:'memory/profile',title:'User Profile & Requests',key:'profile',capabilities:'Inspect exposed preferences, standing rules and observed requests'},
]);
export function memoryCogletStatuses(memory) {
  return memoryCoglets.map(c => ({name:c.name,title:c.title,class:'Memory',
    health:'projected',status:'active',state:'Read-only host projection (not a Wasm guest)',capabilities:c.capabilities,
    available:c.key === 'memory/timeline' ? Object.keys(memory?.[c.key] ?? {}).length > 0 : c.key === 'skills' ? !!memory?.skills?.known?.length : c.key === 'minecraft' ? memory?.minecraft?.available === true : memory?.[c.key]?.available === true}));
}
