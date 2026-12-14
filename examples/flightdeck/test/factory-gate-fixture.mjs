import { installationPrediction } from '../factory-skills.mjs';
export function fixture(skill, {admitted=true,live=true}={}) {
  const events=[],commands=[],updates=[];
  const candidate={...skill,try_prediction:installationPrediction(skill)};
  const context={
    check(){},installedRecipes:new Map(),turnCorrelation:'other',
    requestMemory:{snapshot:()=>({requests:[{id:'a'.repeat(32),factory_ticket_id:'a'.repeat(32),status:'waiting_for_factory'}]}),
      update:(...a)=>updates.push(a),install:s=>events.push(['install',s])},
    factoryWorker:async()=>candidate,
    factory:async(_,c)=>{commands.push(c);return {state:'queued',request:{goal:'{}'}};},
    host:{gate:async c=>{events.push([c.op,c]);return c.op==='gate.admit'?{approved:admitted}:{verdict:live?{Passed:{}}:{Failed:{}}};}},
    run:async f=>f(),native:async(_,__,kind,payload)=>{events.push([kind,payload]);return {committed:{journal:{output_files:{}}}};},
    onAction(){},
  };
  return {context,candidate,events,commands,updates};
}
