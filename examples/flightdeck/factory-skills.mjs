// Factory produces data recipes over installed primitives, never arbitrary code or wire authority.
import { createHash } from 'node:crypto';
export const canonical = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k,x[k]])) : x);
export const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const step = {type:'object',additionalProperties:false,required:['skill','args_json'],properties:{skill:{type:'string'},args_json:{type:'string'}}};
const recipe = {type:'object',additionalProperties:false,required:['id','description','steps'],properties:{
  id:{type:'string'},description:{type:'string'},steps:{type:'array',minItems:1,maxItems:32,items:step}}};
// Predict installation only, not unobserved Minecraft world effects.
export function installationPrediction(skill) {
  return {policy_version:hash(skill),within_steps:1,max_surprise_rate:0,expect:[{
    id:'installed-recipe',start:'TryStart',when:[],within_steps:1,unless_changed:[],
    expect:[{reading:{field:'installed-recipe',pointer:'/files/~1data~1factory-install.json'},op:'Equals',
      value:Buffer.from(canonical(skill)).toString('hex')}]}]};
}
export async function generateSkill(port, ticket, details, catalog, grounding = {}) {
  // A missing named skill is not a missing actuator. Reconsider a null proposal
  // explicitly against the same installed catalog before recording a rejection.
  for (const composition_check of [false, true]) {
    const reply = await port.dispatch({kind:'llm.complete',correlation_id:ticket,payload:{purpose:'native-factory-skill',
      prompt:JSON.stringify({instruction:'Produce a bounded reusable data skill patch for this Factory ticket using only installed primitives with grounded literal arguments. Check composition before declaring a new primitive necessary: mc.goto supports 3D flight waypoints for a flying allay (dance, spin, patrol, orbit, jump, hop, bounce, bob, circle); fill_area/place/clear_area can compose architectural motifs. A missing named dance or building style is not itself a missing capability. Derive local waypoint offsets from observed positions; do not invent an absolute origin. Use only advertised installed operations and respect the observed body/profile, permissions and world limits. Never invent entity/world support or new primitives. If the requested effect truly cannot be composed, or lacks necessary grounding, return skill:null. No arbitrary code. At most 32 steps; never silently truncate requested counts. For jump up and down five times, synthesize ten goto steps alternating observed (x,y+2,z) and (x,y,z), with r:1 and a two-block rise so adjacent waypoints are distinct. Motion/choreography needs no new primitive when grounded 3D goto is available; synthesize its reusable waypoint sequence, not a rejection. The skill ID must start learned_ and contain only lowercase ASCII letters/underscores.',
        ticket,request:details,catalog,grounding,composition_check}),
      schema:{type:'object',additionalProperties:false,required:['skill'],properties:{skill:{anyOf:[{type:'null'},recipe]}}}}});
    if (reply?.kind !== 'llm.reply' || reply.correlation_id !== ticket || reply.payload?.error) throw Error('Factory generation failed');
    const skill = reply.payload.reply?.skill;
    if (skill) return { ...skill, try_prediction: installationPrediction(skill) };
  }
  return null;
}