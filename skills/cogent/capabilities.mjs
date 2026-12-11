// Skill discovery is an availability hint; the runner refreshes registration at dispatch.
import { registration, capability } from './adapter.mjs';
import { skills } from './library.mjs';
const wave1Requirements = Object.freeze({
  'build-shelter': ['mc.blueprint', 'mc.collect'], 'gather-wood': ['mc.collect', 'mc.goto'],
  'go-to': ['mc.goto'], 'follow-friend': ['mc.follow'], unstick: ['mc.goto'],
  'scout-stash': ['mc.goto', 'mc.store'], haul: ['mc.goto', 'mc.take', 'mc.store'],
});
export const wave2Requirements = Object.freeze({
  'craft-tools': ['mc.craft', 'mc.collect'],
  'mine-stone': ['mc.craft', 'mc.collect', 'mc.goto'],
  'mine-iron': ['mc.craft', 'mc.collect', 'mc.smelt', 'mc.explore'],
  'mine-down-safely': ['mc.explore'],
  delve: ['mc.craft', 'mc.collect', 'mc.smelt', 'mc.explore', 'mc.torch', 'mc.goto'],
  'tech-tree': ['mc.craft', 'mc.collect', 'mc.smelt', 'mc.explore'],
  'prepare-for-night': ['mc.eat', 'mc.sleep', 'mc.goto', 'mc.blueprint', 'mc.collect'],
  'eat-when-hungry': ['mc.eat'],
  'get-food': ['mc.harvest'],
  'fight-hostile': ['mc.attack'],
  'flee-and-return': ['mc.goto'],
  'guard-friend': ['mc.attack', 'mc.follow', 'mc.stop'],
  seal_lava: ['mc.place'],
});
export const homesteadRequirements = Object.freeze({
  'farm-and-replant': ['mc.harvest', 'mc.till_sow', 'mc.goto', 'mc.view_container', 'mc.store'],
  'fell-and-replant': ['mc.goto', 'mc.dig', 'mc.place'],
  'sort-chests': ['mc.goto', 'mc.view_container', 'mc.take', 'mc.store'],
});
export function skillRequirements(skill, params = {}, library = skills) {
  let required = library[skill]?.requiredOps || homesteadRequirements[skill] || wave2Requirements[skill] || wave1Requirements[skill];
  if (!required) return null;
  if (skill === 'get-food') required = [params.how === 'sow' ? 'mc.till_sow' : params.how === 'cook' ? 'mc.smelt' : 'mc.harvest'];
  if (skill === 'guard-friend' && params.stop) required = ['mc.stop'];
  if (skill === 'follow-friend' && params.stop) required = ['mc.stop'];
  if (skill === 'scout-stash' && params.mode === 'fetch') required = ['mc.goto', 'mc.take'];
  return required;
}
export function skillAvailability(skill, { registry, config, params = {} } = {}) {
  if (!registry || !config) return { supported: false, reason: 'connected registration and explicit mappings required' };
  let app;
  try { app = registration(registry, config); } catch (e) { return { supported: false, reason: e.message }; }
  const required = skillRequirements(skill, params);
  if (!required) return { supported: false, reason: `unknown skill: ${skill}` };
  const missing = required.filter(op => !config.operations?.[op] || app.actuators?.filter(a => a.name === config.operations[op] && a.args).length !== 1);
  // Presence alone cannot make surface exploration into safe descent or make
  // body-selected torch placement satisfy a coordinate-targeted strategy.
  for (const [op, args] of [['mc.explore', { goal: 'descend', y: 16, distance: 8 }], ['mc.torch', { x: 0, y: 64, z: 0 }]]) {
    // Mixed mining/crafting strategies may finish using current inventory and
    // canonical acts. Their unrepresentable search branch is gated at dispatch.
    if (op === 'mc.explore' && !['mine-down-safely', 'delve'].includes(skill)) continue;
    if (op === 'mc.torch' && skill !== 'delve') continue;
    if (!required.includes(op) || missing.includes(op)) continue;
    try { capability(app, 'act', config.operations[op], { body: config.body, deadline_s: 60, args }); }
    catch { missing.push(op); }
  }
  if (skill === 'farm-and-replant' && !missing.includes('mc.view_container')) {
    try { capability(app,'act',config.operations['mc.view_container'],{body:config.body,deadline_s:20,args:{x:0,y:64,z:0}}); }
    catch { missing.push('mc.view_container'); }
  }
  if (skill === 'farm-and-replant' && !missing.includes('mc.harvest')) {
    const crop = (params.crop ?? 'minecraft:wheat').slice(10);
    try { capability(app, 'act', config.operations['mc.harvest'], {body:config.body,deadline_s:60,args:{crop,count:params.count ?? 64,replant:true}}); }
    catch { missing.push('mc.harvest'); }
  }
  if (skill === 'fell-and-replant') {
    for (const [op,args] of [['mc.goto',{x:0,y:64,z:0,r:1}],['mc.dig',{x:0,y:64,z:0,expectedBlock:'minecraft:oak_log'}],['mc.place',{x:0,y:64,z:0,block:'minecraft:oak_sapling',face:'top'}]]) {
      if (missing.includes(op)) continue;
      try { capability(app,'act',config.operations[op],{body:config.body,deadline_s:40,args}); }
      catch { missing.push(op); }
    }
  }
  if (skill === 'eat-when-hungry' && (!config.survival || app.sensors?.filter(s => s.name === config.survival && s.pull?.args).length !== 1)) missing.push('survival food sensor');
  return { supported: !missing.length, ...(missing.length ? { reason: `unsupported skill ${skill}: missing ${missing.join(', ')}`, missing } : {}) };
}
export function availableSkills(names, context) { return names.filter(skill => skillAvailability(skill, context).supported); }

// Refresh discovery from the connected app, never inferred actuator aliases.
// Future body operations can be watched without granting the runner new acts.
export function advertisedOperations(registry, config) {
  const app = registration(registry, config), ops = [];
  const mappings = { ...config.operations };
  for (const [op, name] of Object.entries(config.factory?.capabilityMappings ?? {})) {
    if (!/^mc\.[a-z][a-z0-9_]*$/.test(op) || !/^[a-z][a-z0-9_]{0,63}$/.test(name) || (mappings[op] && mappings[op] !== name)) throw new Error('invalid discovery-only capability mapping');
    mappings[op] = name;
  }
  if (new Set(Object.values(mappings)).size !== Object.keys(mappings).length) throw new Error('ambiguous capability mappings');
  for (const [op, name] of Object.entries(mappings)) {
    const matches = app.actuators?.filter(a => a.name === name) ?? [];
    if (matches.length === 1 && matches[0].args) {
      if (op === 'mc.view_container') {
        try { capability(app,'act',name,{body:config.body,deadline_s:20,args:{x:0,y:64,z:0}}); }
        catch { continue; }
      }
      ops.push(op);
    }
  }
  const sensors = app.sensors?.filter(s => s.name === config.survival) ?? [];
  if (config.survival && sensors.length === 1 && sensors[0].pull?.args) ops.push('mc.survival');
  return ops.sort();
}
export function advertisedReadOperations(registry, config) {
  const app = registration(registry, config);
  const containers = app.sensors?.filter(s => s.name === config.container) ?? [];
  return config.container && containers.length === 1 && containers[0].pull?.args ? ['mc.view_container'] : [];
}
