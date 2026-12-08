import assert from 'node:assert/strict';
import {initialMemory,step,instructionDispatchable} from '../minds/instructions/index.js';
import {context,body,owner,heard,move} from '../evals/instructions/cases.mjs';
const player='p_cold_delegate';
let runs=0;
for (const arrivalBeforeRevoke of [false,true]) for (const stopBeforeRegrant of [false,true]) {
 const policy={enabled:true,dataClass:'adult',allowMinors:false,epoch:'one',delegates:[player]};
 const ctx={...context,delegation:policy};
 let out=step(heard(`cold-${runs}`,'Move stone from source to target.',{player}),initialMemory(body,owner,ctx));
 const request=out.actions[0];
 const answer={kind:'llm.reply',body,correlation_id:request.correlation_id,payload:{reply:move()}};
 if(arrivalBeforeRevoke) out=step(answer,out.memory);
 const retained=out.actions.slice();
 out=step({kind:'instruction.context',body,payload:{...ctx,delegation:{...policy,delegates:[],epoch:'two'}}},out.memory);
 const stop=out.actions.find(a=>a.kind==='mc.stop');
 const ack=()=>{if(stop)out=step({kind:'mc.result',body,correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped'}},out.memory);};
 if(stopBeforeRegrant)ack();
 out=step({kind:'instruction.context',body,payload:{...ctx,delegation:{...policy,epoch:'three'}}},out.memory);
 if(!stopBeforeRegrant)ack();
 for(const a of retained)assert.equal(instructionDispatchable(a,out.memory),false);
 out=step(answer,out.memory);
 assert.equal(out.actions.length,0);
 assert.equal(out.memory.core.job,null);
 // A new authenticated owner request can proceed after the stop fence.
 const fresh=step(heard(`owner-${runs}`,'Move stone from source to target.',{player:owner}),out.memory);
 assert.equal(fresh.actions[0]?.kind,'llm.complete');
 runs++;
}
console.log(`PASS ${runs} independently enumerated revoke/regrant/late-arrival schedules; no old effect revives and owner can proceed`);
