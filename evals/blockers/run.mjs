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
  delete sensor.value.properties.bodies.items.properties.play_profile;
  // Freeze the operation catalog used by this corpus, including its ordering.
  // New optional operations belong in production registration, not old prompts.
  sensor.value.properties.bodies.items.properties.activity.properties.operation.enum = [
    'mc.attack','mc.blueprint','mc.breed','mc.clear_area','mc.collect','mc.craft',
    'mc.dig','mc.eat','mc.explore','mc.feed','mc.fill_area','mc.follow','mc.give',
    'mc.goto','mc.harvest','mc.ignite','mc.interact','mc.pickup','mc.place','mc.preview',
    'mc.query','mc.reply','mc.sleep','mc.smelt','mc.stop','mc.store','mc.take',
    'mc.till_sow','mc.torch','mc.trade','mc.view_container','menu.open',
    'villager.look','villager.move','villager.say','villager.say_local',
  ];
  // Entity identity/name observations were added after this frozen corpus.
  const entities=sensor.value.properties.bodies.items.properties.data.properties.entities.items.properties;
  delete entities.entity; delete entities.name;
  // This authored corpus predates the native 64-block owner gaze contract.
  // Project only this request-local schema back to its recorded six-block
  // limits; production registration and canonical schemas stay unchanged.
  const snapshot=sensor.value.properties.bodies.items.properties.data.properties.owner.properties.snapshot.properties;
  for(const field of ['looking_at','entity']) snapshot[field].oneOf[0].properties.distance.maximum=6;
  // This frozen corpus predates optional water-surface observations.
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
