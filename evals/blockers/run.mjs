import {followGuide} from '../../connector/capability-catalog.mjs';
import {historicalFollowGuide} from '../../connector/test/historical-follow-guide.mjs';
import {pathToFileURL} from 'node:url';
import {registration} from '../../connector/capability-catalog.mjs';
import {playProfileGuide} from '../../connector/play-profile.mjs';
import {canonicalJSON,createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {cases,expected} from './cases.mjs';
export const directory = new URL('./recordings/',import.meta.url);
export const schema = {type:'object',additionalProperties:false,required:['text'],properties:{text:{type:'string',minLength:1}}};
export function request(c) {
  const app = registration({routes:new Map([['h_00000001',{capabilities:{ops:['mc.clear_area','mc.follow','mc.stop','mc.reply']}}]])});
  // Replay the historical prompt unchanged. Current profile projection has
  // independent public-bridge tests; do not re-key authored recordings.
  app.guide=app.guide.replace(`${playProfileGuide}\n\n`,'').replace(followGuide,historicalFollowGuide);
  const sensor=app.sensors.find(s=>s.name==='mc_state');
  // The frozen corpus predates the opt-in hazard operations. Keep its exact
  // historical activity vocabulary without changing production registration.
  const operation=sensor.value.properties.bodies.items.properties.activity.properties.operation;
  operation.enum=operation.enum.filter(op=>!['mc.spawn_entity','mc.seal_liquid','mc.escape_liquid','mc.dig_down','mc.vein_mine','mc.claim_subzone'].includes(op));
  delete sensor.value.properties.bodies.items.properties.play_profile;
  // Frozen inputs predate negotiated workspace identity; retain original bytes.
  delete sensor.value.properties.bodies.items.properties.data.properties.world_id;
  // Advisory Fabric perception/memory postdate this frozen authored corpus.
  const data = sensor.value.properties.bodies.items.properties.data.properties;
  delete data.perception;
  delete data.container_memory;
  // Placement evidence postdates this frozen corpus; omit it only in replay.
  delete data.evidence;
  // Entity identity/name observations were added after this frozen corpus.
  const entities=sensor.value.properties.bodies.items.properties.data.properties.entities.items.properties;
  delete entities.entity; delete entities.name;
  // This authored corpus predates the native 64-block owner gaze contract.
  // Project only this request-local schema back to its recorded six-block
  // limits; production registration and canonical schemas stay unchanged.
  const snapshot=sensor.value.properties.bodies.items.properties.data.properties.owner.properties.snapshot.properties;
  for(const field of ['looking_at','entity']) snapshot[field].oneOf[0].properties.distance.maximum=6;
  // This frozen corpus also predates optional water-surface observations.
  delete snapshot.fluid_hit; delete snapshot.water_surface;
  return {purpose:'owner-blocker-regression',schema,prompt:JSON.stringify({
    guide:app.guide,state_sensor:app.sensors.find(s=>s.name==='mc_state'),
    state:c.state,owner_line:c.line,
    instruction:'Answer the owner from these observations only; do not dispatch an action.'})};
}
// Exact golden grading is deliberate: this finite corpus proves the expected job,
// task ID and cancel offer, and rejects any extra unsupported assertion in prose.
// It is not a general semantic classifier or a runtime reply/intent router.
export function grade(reply) {return canonicalJSON(reply) === canonicalJSON({text:expected});}
export async function run() {
  const port = createModelPort({backend:recordedBackend({directory})});
  const rows = [];
  for (const c of cases) {
    const event = await port.dispatch({kind:'llm.complete',correlation_id:c.id,payload:request(c)});
    rows.push({id:c.id,expected:c.accept,accepted:!!event.payload.reply && grade(event.payload.reply),error:event.payload.error});
  }
  const failures = rows.filter(r=>r.error || r.expected !== r.accepted).map(r=>r.id);
  return {scope:'authored synthetic recorded-reply golden regression, not live-model accuracy',
    cases:rows.length,accepted:rows.filter(r=>r.accepted).length,rejected:rows.filter(r=>!r.accepted).length,
    failures,passed:failures.length===0};
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report=await run();console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1;
}
