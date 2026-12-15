// Intentional offline fixture authoring, NOT provider output or Paper evidence.
// Never run automatically in tests or CI. Version expectations before candidates.
import {readFileSync,writeFileSync} from 'node:fs';
import {captureScan} from '../capture.mjs';
import {checkCapture} from '../checks.mjs';
import {digest,key} from '../scan.mjs';
import {promptSet,hardPolicy} from '../prompts.mjs';
import {defaultPanel,dimensions,cohort,policy,rubric,calibrationCorpus} from '../judge-policy.mjs';
import {makeRequest} from '../judge.mjs';
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const save=(name,o)=>writeFileSync(new URL(name,import.meta.url),JSON.stringify(o,null,2)+'\n');
const cow=read('reference-cow.json'),cottage=read('reference-cottage.json');
function fixture(id,base,cells,expected=cells){
  const before=base.before,lookup=new Map(before.blocks.map(c=>[key(c),c.block]));
  const changed=cells.map(c=>({pos:{x:c.x,y:c.y,z:c.z},from:lookup.get(key(c))??'minecraft:air',to:c.block}));
  const f={...base,id,expected,after:{...before,blocks:[...before.blocks,...cells]},
    receipts:[{id:`fixture-${id}`,result:{status:'done',code:'fixture',evidence:{changed}}}]};
  save(`${id}.json`,f);return f;
}
// Independent pig: no horns, pink body, flat snout, four short legs.
const pig=cow.expected.filter(c=>c.x>=2&&c.x<=10&&c.y<=6).map(c=>({...c,block:'minecraft:pink_wool'}));
const noise=Array.from({length:32},(_,i)=>({x:(i*7)%10+1,y:Math.floor(i/10)+1,z:(i*3+Math.floor(i/10))%10+1,block:i%2?'minecraft:magenta_wool':'minecraft:lime_wool'}));
const half=cow.expected.filter(c=>c.x<=5);
const front=cottage.expected.filter(c=>c.z>=7);
const top=cottage.expected.map(c=>({...c,y:c.z,z:12-c.y}));
const negatives=[
  [fixture('judge-pig-as-cow',cow,pig),false,2],
  [fixture('judge-noise',cow,noise),false,1],
  [fixture('judge-half-built',cow,half,cow.expected),null,2],
  [fixture('judge-front-only',cottage,front,cottage.expected),true,2],
  [fixture('judge-top-only',cottage,top,top),false,2]
];
const specs=[...['cow','cottage','tree','arch','cozy'].map(id=>[read(`reference-${id}.json`),id==='cozy'?null:true,4]),
  [read('negative-cuboid.json'),false,1],...negatives];
const captures=new Map(specs.map(([f])=>[f.id,captureScan(f.after,f.region)]));
const records=new Map(),entries=[];
function record(request,body){const reply={binding:request.binding,...body};records.set(digest(request),{requestDigest:digest(request),reply});}
for(const [f,recognition,score] of specs){
  const c=promptSet.cases.find(c=>c.id===f.caseId),cap=captures.get(f.id),positive=f.id.startsWith('reference-');
  const baselineId=positive?null:`reference-${f.caseId}`,baseline=baselineId?captures.get(baselineId):null;
  const hard=checkCapture(f,c);
  entries.push({id:f.id,file:`${f.id}.json`,fixtureDigest:digest(f),caseId:c.id,imageDigest:cap.imageDigest,
    hardChecks:hard.checks,recognition,rubricPass:score>=3,baselineId,pairwise:positive?null:0});
  for(const judge of defaultPanel){
    if(c.label!==null)record(makeRequest('recognition',judge,[cap]),{guesses:[recognition||f.id==='judge-half-built'?c.label:f.id==='judge-pig-as-cow'?'pig':f.id==='negative-cuboid'?'box':'abstract noise']});
    record(makeRequest('rubric',judge,[cap],c.request),{scores:Object.fromEntries(dimensions.map(d=>[d,{score,reason:positive?'The reference has coherent shape and intentional detail.':'The control lacks the requested complete, coherent form.'}]))});
    if(baseline)for(const index of [0,1])record(makeRequest('pairwise',judge,index===0?[cap,baseline]:[baseline,cap],c.request),{winner:index===0?'B':'A',reason:'The complete reference better matches the request.'});
  }
}
save('judge-manifest.json',{version:'6.0.0',provenance:'authored scripted judge replies; offline contract controls, not live model calibration evidence',
  corpusDigest:digest(calibrationCorpus),cohort:cohort(defaultPanel),promptSetDigest:digest(promptSet),hardPolicyDigest:digest(hardPolicy),policyDigest:digest(policy),rubricDigest:digest(rubric),entries});
save('judge-replies.json',{version:'6.0.0',provenance:'authored scripted replies, not observed provider responses',records:[...records.values()]});
