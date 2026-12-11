#!/usr/bin/env node
// Opt-in LIVE smoke (spends ~US$0.06 on Replicate). Never run in CI:
//   token-broker exec --scope user/replicate --reason "CB-8 smoke" -- node evals/creative-text3d/live-smoke.mjs OUT_DIR ["a cow"]
// The token comes only from the broker-injected REPLICATE_API_TOKEN env var.
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {textTo3D,createReplicateProvider} from '../../minds/text3d/index.js';
import {renderDesign} from '../../minds/design/render.js';
const [out,prompt='a cow standing, simple low-poly animal']=process.argv.slice(2);
if(!out||process.env.CI){console.error('Usage: token-broker exec --scope user/replicate -- node evals/creative-text3d/live-smoke.mjs OUT_DIR [PROMPT] (refuses under CI)');process.exit(2);}
const base=createReplicateProvider({token:process.env.REPLICATE_API_TOKEN});
await mkdir(out,{recursive:false});
const recorded=[];let glb=null;
const provider={name:base.name,
  submit:async(r,d)=>{const v=await base.submit(r,d);recorded.push({op:'submit',request:{version:r.version,input:r.input},response:v});return v;},
  poll:async(id,d)=>{const v=await base.poll(id,d);recorded.push({op:'poll',id,response:v});return v;},
  download:async(u,o)=>{glb=await base.download(u,o);recorded.push({op:'download',url:u,bytes:glb.length});await writeFile(path.join(out,'model.glb'),glb,{flag:'wx'});await writeFile(path.join(out,'recorded.json'),JSON.stringify(recorded,null,2)+'\n',{flag:'wx'});return glb;}};
const policy={data_class:'adult',mode:'blocklist-moderation',reply_chars:{adult:200,minor:200}};
const result=await textTo3D({prompt,policy,provider,size:[20,14,12],log:e=>console.error(JSON.stringify({stage:e.stage,status:e.status,ms:e.ms,usd:e.estimatedUsd}))});
await writeFile(path.join(out,'import.json'),JSON.stringify({artifact:result.artifact,report:result.report,cost:result.cost,glbSha256:result.glbSha256},null,2)+'\n',{flag:'wx'});
for(const f of renderDesign(result.artifact))await writeFile(path.join(out,`view-${f.azimuth}.png`),f.png,{flag:'wx'});
console.log(JSON.stringify({model:result.model,cells:result.artifact.cells.length,glbBytes:glb.length,estimatedUsd:result.cost.estimatedUsd,output:path.resolve(out)}));
