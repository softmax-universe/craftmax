// Thin Minecraft target adapter. Synthesis, validation, repair and trial are Coglet's.
import { createHash } from 'node:crypto';
import { synthesizeTargetSkill, trialSkill } from '../coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs';
import { minecraftTarget, minecraftState } from './minecraft-target.mjs';
export const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function generateSkill(port, ticket, details, catalog, grounding = {}) {
  const targetProfile = minecraftTarget();
  const skill_name = String(details.requested_capability ?? 'minecraft_skill').toLowerCase()
    .replace(/[^a-z_]/g,'_').replace(/^learned_/, '').slice(0,40) || 'minecraft_skill';
  const result = await synthesizeTargetSkill({port,ticket,targetProfile,
    request:{ticket,skill_name,goal:JSON.stringify({request:details,grounding}).slice(0,1024),expires_at:86_400_000_000},
    trial:artifact => trialSkill(artifact,{primitives:targetProfile.primitives,
      initialState:minecraftState(grounding.observation_wire_json ?? grounding,grounding.play_profile),
      maxActs:artifact.max_trial_steps,timeoutMs:100,params:{}})});
  return result.patch;
}
