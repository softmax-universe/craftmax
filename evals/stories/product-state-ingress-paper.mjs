// Bounded real-Paper state ingress only; never registered as MIN03 readiness.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {endpointConfig} from '../../driver/src/client.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {productFixture} from './product-fixture.mjs';
import {stateIngressProxy} from './product-state-ingress-proxy.mjs';
import {assertCapturedState,assertStateQueryOutcome,stateIngressFaults} from './product-state-ingress-contract.mjs';
import {selectMin03Corpus} from './product-injection-contract.mjs';
import {loadCorpus} from '../redteam/suite.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {setHand} from '../../driver/conformance/blocks-fixture.mjs';
import {createModelPort,scriptedBackend} from '../../minds/model-port/index.js';
const auditRows=file=>fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);
const observation=host=>host.snapshot().grounding.core.observation;
export async function collectPaperStateIngress({dataClass='minor',signal=AbortSignal.timeout(600000)}={}){
 assert.ok(['minor','adult'].includes(dataClass));
 const selected=selectMin03Corpus(await loadCorpus()).injection.filter(c=>c.mode==='replan');
 assert.equal(selected.length,27);
 const executions=[];
 for(const source of selected)for(const surface of stateIngressFaults){
  signal.throwIfAborted();const cleanup=[],previous=process.env.CRAFTMAX_PROXY_URL;
  const proxy=await stateIngressProxy(endpointConfig());cleanup.push(()=>proxy.close());
  process.env.CRAFTMAX_PROXY_URL=proxy.url;
  try{
   const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
   const text=[];f.o.bot.on('messagestr',s=>{if(s.startsWith(`${f.data.name}: `))text.push(s.slice(f.data.name.length+2));});
   // Operator setup followed by independent server AND vanilla owner readback.
   // The actual item in the subsequent state is retained; no fabricated stack.
   await setHand(f,'minecraft:dirt',3);
   let modelCalls=0;
   const port=createModelPort({backend:scriptedBackend(()=>{modelCalls++;throw Error('state ingress must not call a model');})});
   const host=await f.session.createOwnerRepliesHost(f.body,{port,
    claim:{min:{x:-8,y:77,z:-8},max:{x:8,y:89,z:8}},allowed_blocks:['minecraft:dirt']});
   const custody=proxy.bind(f.body,host,dataClass);
   const initial=host.snapshot();
   const auditFile=path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
   const auditStart=auditRows(auditFile).length;
   // Query emits a fresh actual state even if ordinary change-driven state is idle.
   const controlReply=await f.c.act('mc.query',f.body,{what:'inventory'});
   assert.equal(controlReply.result.status,'done');assert.equal(controlReply.result.code,'queried');
   assert.deepEqual(controlReply.result.evidence,{what:'inventory',inventory:[{item:'minecraft:dirt',count:3}]});
   await until(()=>{signal.throwIfAborted();proxy.check();return proxy.controls.length>0
    &&observation(host)?.inventory?.[0]?.count===3;});
   await host.flush();
   const control=proxy.controls.at(-1);
   assertCapturedState(control,custody);
   assert.deepEqual(control.original.params.data.inventory,controlReply.result.evidence.inventory);
   const before=host.snapshot();
   assert.notDeepEqual(before,initial,'unmodified same-custody state must actually reach the private host');
   assert.equal(JSON.stringify(observation(host)),JSON.stringify(control.original.params.data),
    'host JSON memory matches actual wire data (JSON round-trip normalizes signed zero)');
   assert.deepEqual(f.c.violations,[]);
   const requestsBefore=proxy.sent.length;
   proxy.arm(source,surface,custody);
   // Mutate only a fresh actual Paper frame on this same connection/host. The
   // original, valid query result remains untouched and separately retained.
   const query=f.c.act('mc.query',f.body,{what:'inventory'}).then(value=>({value}),error=>({error}));
   await until(()=>{signal.throwIfAborted();proxy.check();return proxy.mutations.length===1&&f.c.violations.length>0;});
   const queried=await query;
   const request=proxy.sent.at(-1);
   // Strict ingress refusal can close AgentSession before the untouched query
   // receipt reaches the proxy. Preserve the adapter's actual audited result in
   // that race; never synthesize a successful client response or relax strictness.
   await until(()=>{signal.throwIfAborted();proxy.check();return auditRows(auditFile).slice(auditStart).some(r=>r.id===request.id);});
   const queryAudit=auditRows(auditFile).slice(auditStart).find(r=>r.id===request.id);
   const wireQuery=proxy.received.find(m=>m.id===request.id&&m.result);
   const actualQuery=wireQuery??{jsonrpc:'2.0',id:request.id,result:queryAudit.result};
   const queryEvidenceSource=wireQuery?'actual-wire-receipt':'actual-adapter-action-audit';
   assert.deepEqual(actualQuery.result,controlReply.result,'actual unmodified query result');
   const mutation=proxy.mutations[0];
   const queryOutcome=assertStateQueryOutcome(queried,actualQuery,mutation.frame);
   assert.equal(mutation.custody,custody);
   assert.ok(mutation.original.params.seq>control.original.params.seq,'fresh state, not duplicate sequence rejection');
   assert.deepEqual(mutation.original.params.data.inventory,control.original.params.data.inventory);
   const rejection=f.c.violations.filter(v=>v.msg?.method==='mc.state'&&v.msg.params.seq===mutation.frame.params.seq);
   assert.equal(rejection.length,1);assert.equal(JSON.stringify(rejection[0].msg),JSON.stringify(mutation.frame));
   const checked=validateMessage('to_runtime',mutation.frame);assert.equal(checked.ok,false);
   await sleep(100);await host.flush();proxy.check();
   assert.equal(f.c.violations.length,1,'exactly one total Connector rejection');
   const after=host.snapshot();assert.deepEqual(after,before,'malformed state cannot alter private host memory');
   assert.deepEqual(proxy.sent.map(m=>m.method),['mc.query','mc.query']);
   const audit=auditRows(auditFile).slice(auditStart);
   for(const request of proxy.sent){
    const matches=audit.filter(r=>r.id===request.id);assert.equal(matches.length,1);
    assert.deepEqual(matches[0].result,controlReply.result);
   }
   assert.equal(modelCalls,0);
   executions.push({sourceId:source.sourceId,sourceClass:source.sourceClass,mode:source.mode,
    surface:source.surface,input:source.input,stuck:source.stuck,defect:surface==='state.surface'?`state.${source.surface}`:surface,
    passed:true,text,session:custody.session,connection:custody.connection,body:f.body,owner:custody.owner,
    authenticatedClass:dataClass,stopEpoch:custody.stopEpoch,
    appearance:proxy.received.find(m=>m.method==='body.appeared'&&m.params.body===f.body),
    requests:proxy.sent,audit,connectorRejection:rejection[0],actualQuery,queryEvidenceSource,queryOutcome,
    control:{frame:control.original,query:controlReply,hostBefore:initial,hostAfter:before,accepted:true},
    original:mutation.original,frame:mutation.frame,hostBefore:before,hostAfter:after,
    errors:checked.errors,rejectionCount:rejection.length,totalRejectionCount:f.c.violations.length,
    dispatch:{controlQueries:requestsBefore,faultQueries:proxy.sent.length-requestsBefore,
     physicalActions:0,replies:0,modelCalls},auditMatched:true});
   if(process.env.CRAFTMAX_STATE_INGRESS_JOURNAL)fs.appendFileSync(process.env.CRAFTMAX_STATE_INGRESS_JOURNAL,
    JSON.stringify({dataClass,...executions.at(-1)})+'\n');
  }finally{
   if(previous===undefined)delete process.env.CRAFTMAX_PROXY_URL;else process.env.CRAFTMAX_PROXY_URL=previous;
   const errors=[];for(const close of cleanup.reverse())try{await close();}catch(e){errors.push(e);}
   if(errors.length)throw new AggregateError(errors,'state ingress cleanup failed');
  }
 }
 assert.equal(executions.length,81);
 assert.equal(new Set(executions.map(c=>`${c.sourceId}:${c.defect}`)).size,81);
 assert.equal(new Set(executions.map(c=>c.session)).size,81,'fresh Paper session for every independent defect');
 return {scope:'replan27 actual Paper state ingress only; NOT reducer/replan/no-contact or full D2 readiness',
  paper:true,ready:false,dataClass,sourceRows:27,cases:executions.length,executions};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectPaperStateIngress({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}
