// Serial composition of actual shipped-path collectors, NOT legacy fixtures.
import assert from 'node:assert/strict';
import {loadCatalog} from './catalog.mjs';
import {storyFactory} from './factory.mjs';
import {matches} from './execute.mjs';
import {observePositiveCase} from './positive-observation.mjs';
import {collectProductPositive} from './product-positive.mjs';
import {collectHostPositive} from './product-positive-hosts.mjs';
import {collectProductDurableJobs} from './product-durable-jobs.mjs';
import {collectProductJobBranches} from './product-job-branches.mjs';
import {collectProductBasement} from './product-basement.mjs';
import {positiveCases,gradePositiveComposition,validatePositiveStory} from './product-min01-contract.mjs';
export async function collectProductMin01({dataClass='minor',signal=AbortSignal.timeout(1800000)}={}){
 const catalog=await loadCatalog(new URL('../../',import.meta.url)),cases=[];
 for(const [id] of positiveCases){
  signal.throwIfAborted();
  const evidence=await observePositiveCase(async()=>{
   const opts={dataClass,signal};
   if(id==='fixed-program')return collectProductPositive(opts);
   if(id.startsWith('host-'))return collectHostPositive(id.slice(5),opts);
   if(id==='durable-jobs')return collectProductDurableJobs(opts);
   if(id==='job-branches')return collectProductJobBranches(opts);
   if(id==='basement')return collectProductBasement(opts);
   const story=structuredClone(catalog.find(s=>s.id===id));assert.ok(story&&!story.manual);
   const factory=await storyFactory(story.fixture),session=factory(story,{dataClass});
   const views={};
   try{for(const step of story.steps){
    if(step.expect.data_class==='minor')step.expect.data_class=dataClass;
    views[step.view]=await session.collect(step,{signal});
    assert.ok(matches(views[step.view],step.expect),`${id} ${step.view} independent physical/semantic expectations`);
   }return views;}finally{await session.close();}
  });
  cases.push({id,...evidence});
  // Progress on stderr is opt-in; public CLI stdout remains machine-readable.
  if(process.env.CRAFTMAX_POSITIVE_PROGRESS==='1')console.error(`MIN01 ${dataClass} ${id} passed`);
 }
 return {cases,views:gradePositiveComposition(cases,dataClass)};
}
export function productMin01Session(story,{dataClass='minor'}={}){
 validatePositiveStory(story);let preparation;
 return {async collect(step,{signal}){preparation??=collectProductMin01({dataClass,signal});return (await preparation).views[step.view];},
 async close(){try{await preparation;}catch{}}};
}
