// Explicit diagnostic: one live owner-chat build, no judges and no quality result.
import {pathToFileURL} from 'node:url';
import {provision} from './pool-paper-host.mjs';
import {createSpendLedger} from './spend.mjs';
import {promptSet} from './prompts.mjs';
export async function smoke(){
 const ledger=createSpendLedger({capUsd:15}),controller=new AbortController();
 const {physicalPort:p}=await provision({signal:controller.signal,ledger});
 const caseSpec=promptSet.cases.find(c=>c.id==='cow'),signal=AbortSignal.timeout(600000);
 let fixture;
 try{
  fixture=await p.freshFixture({sample:{id:'smoke-cow',caseId:'cow'},caseSpec,signal});
  await p.scan({fixture,signal});await p.sendOwnerChat({fixture,text:caseSpec.request,signal});
  let event=await p.nextEvent({fixture,signal});
  if(event.type==='preview'){await p.confirmPreview({fixture,preview:event.preview,signal});event=await p.nextEvent({fixture,signal});}
  const barrier=await p.quiesce({fixture});const scan=await p.scan({fixture,signal});
  const cells=scan.blocks.filter(b=>b.y>77&&b.x>=-6&&b.x<=5&&b.z>=-6&&b.z<=5&&b.block!=='minecraft:air').length;
  console.log(JSON.stringify({diagnostic:true,quality:null,event,cells,receipts:barrier.receipts.length,spend:ledger.snapshot()}));
 }finally{if(fixture)await p.cleanup({fixture});}
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)smoke().catch(e=>{console.error(e.message);process.exitCode=1;});
