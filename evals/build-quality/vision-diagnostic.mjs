// Explicit bounded live diagnostic. Never calibration, quality or baseline proof.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureScan} from './capture.mjs';
import {provision,panel} from './pool-paper-host.mjs';
import {createSpendLedger} from './spend.mjs';
export async function diagnoseVision({outPath,signal=AbortSignal.timeout(150000)}={}){
 const fixture=JSON.parse(readFileSync(new URL('./calibration/reference-cow.json',import.meta.url)));
 const image=captureScan(fixture.after,fixture.region),ledger=createSpendLedger({capUsd:15});
 const {port}=await provision({signal,ledger}),results=[];
 for(const judge of panel){
  try{
   const reply=await port.complete({...judge,layer:'diagnostic',images:[{mimeType:'image/png',data:Buffer.from(image.png).toString('base64')}],prompt:{instruction:'Describe only the visible object, its shapes and colours. Do not infer from these instructions. If no image is visible say so.',output:{description:'string'}},binding:{modelId:judge.modelId,imageDigests:[image.imageDigest]}},{signal});
   results.push({model:judge.modelId,description:reply.description});
  }catch{results.push({model:judge.modelId,error:'provider_or_schema_failure'});}
 }
 const report={diagnostic:true,quality:null,imageDigest:image.imageDigest,width:image.width,height:image.height,results,spend:ledger.snapshot()};
 if(outPath){mkdirSync(dirname(outPath),{recursive:true});writeFileSync(outPath,JSON.stringify(report,null,2)+'\n');}
 return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await diagnoseVision({outPath:process.argv[2]})));
