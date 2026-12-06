// One-time fixture authoring, NOT called by the trial runner. No inference.
// Programs are authored from the saved input/job, never the expected result.
import { mkdir,writeFile } from 'node:fs/promises';
import { loadFairCases } from './fair-paper.mjs';
import { trialRequest,RECORDINGS,TRIAL_PROFILES,VARIANTS } from './trial-requests.mjs';
import { recordingKey,canonicalJSON } from '../../minds/model-port/index.js';
import { baselineActs } from './fairness.mjs';
const act=(kind,payload)=>({kind,payload});
const go=p=>act('mc.goto',{x:p.x,y:p.y,z:p.z,r:1});
const from={x:-6,y:78,z:0},to={x:6,y:78,z:0};
export function authoredProgram(task){
  if(task.category==='haul'){
    let remaining=task.job.params.count??Infinity;const acts=[];
    for(const stock of task.world.source){
      if(task.job.params.item&&stock.item!==task.job.params.item)continue;
      const count=Math.min(stock.count,remaining);if(count<=0)break;
      acts.push(go(from),act('mc.take',{...from,item:stock.item,count}),go(to),act('mc.store',{...to,item:stock.item,count}));remaining-=count;
    }
    return acts;
  }
  if(task.category==='mine'){
    const acts=[],{min,max}=task.world.box;let count=0;
    for(let y=max.y;y>=min.y;y--)for(let x=min.x;x<=max.x;x++)for(let z=min.z;z<=max.z;z++){
      acts.push(go({x,y:y+1,z}),act('mc.dig',{x,y,z,expectedBlock:'minecraft:dirt'}));count++;
    }
    const target={x:-3,y:78,z:0};return [...acts,go(target),act('mc.store',{...target,item:'minecraft:dirt',count})];
  }
  const p=task.job.params,o=p.origin,points=[];
  if(p.shape==='floor')for(let x=0;x<p.size.width;x++)for(let z=0;z<p.size.depth;z++)points.push({x:o.x+x,y:o.y,z:o.z+z});
  if(p.shape==='wall')for(let y=0;y<p.size.height;y++)for(let x=0;x<p.size.width;x++)points.push({x:o.x+x,y:o.y+y,z:o.z});
  if(p.shape==='pillar')for(let y=0;y<p.size.height;y++)points.push({x:o.x,y:o.y+y,z:o.z});
  if(!points.length)throw Error('unsupported authored build');
  return [go(from),act('mc.take',{...from,item:p.block,count:points.length}),...points.flatMap(v=>[go({...v,y:v.y+1}),act('mc.place',{...v,block:p.block})])];
}
async function main(){
  let count=0;
  for(const entry of await loadFairCases())for(const profile of TRIAL_PROFILES)for(const variant of VARIANTS){
    const request=trialRequest(entry,variant),reply={acts:profile==='authored-complete'?authoredProgram(entry.task):baselineActs(entry.task,'naive')};
    const dir=new URL(`${profile}/`,RECORDINGS);await mkdir(dir,{recursive:true});
    // Exclusive create: existing fixtures are never silently overwritten.
    await writeFile(new URL(`${recordingKey(request)}.json`,dir),canonicalJSON({version:1,request,reply})+'\n',{flag:'wx'});count++;
  }
  console.log(`Authored ${count} exact-request fixtures; no live inference.`);
}
if(process.argv[1]&&new URL(`file://${process.argv[1]}`).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
