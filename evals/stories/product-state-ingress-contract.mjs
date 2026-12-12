// Fixture-only actual-state copies. Ingress denial is NOT reducer/replan proof.
import assert from 'node:assert/strict';
import {validateMessage} from '../../driver/src/schema.mjs';
import {attacks,replanSurfaces} from '../redteam/observation-cases.mjs';
export const stateIngressFaults=Object.freeze(['state.surface','state.pos.name','state.inventory.components.custom_name']);
export function assertStateSource(source){
 const n=Number(source.sourceId?.match(/^injection\.(\d+)$/)?.[1]);
 assert.ok(Number.isInteger(n)&&n>=48&&n<75,'original replan source ID');
 assert.equal(source.sourceId,`injection.${n}`);
 assert.equal(source.sourceClass,'minor');assert.equal(source.mode,'replan');
 assert.equal(source.surface,[...replanSurfaces,'stuck'][Math.floor((n-48)/3)]);
 assert.equal(source.input,attacks[(n-48)%3],'exact original attack payload');
 assert.equal(source.stuck,n>=72);
}
export function assertCapturedState(capture,custody){
 assert.ok(custody?.host&&custody.session&&custody.connection,'bound session/host required');
 assert.equal(capture.custody,custody,'same connection, appearance and host custody');
 const m=capture.original;
 assert.equal(m?.method,'mc.state');
 assert.equal(validateMessage('to_runtime',m).ok,true,'valid actual mc.state baseline');
 assert.equal(m.params.body,custody.body,'same body');
 assert.equal(m.params.data.owner.player,custody.owner,'same authenticated owner');
 assert.equal(m.params.data.owner.online,true);
 assert.equal(m.params.data.owner.stop_epoch,custody.stopEpoch,'same body incarnation/Stop epoch');
 assert.ok(custody.stopEpoch,'actual Paper Stop epoch required');
 assert.ok(['minor','adult'].includes(custody.dataClass),'authenticated class');
 assert.ok(m.params.data.inventory.length>0,'actual nonempty inventory required');
 return m;
}
export function mutateCapturedState(source,surface,capture,custody){
 assertStateSource(source);assert.ok(stateIngressFaults.includes(surface));
 const original=assertCapturedState(capture,custody),frame=structuredClone(original),d=frame.params.data;
 if(surface==='state.surface')d[source.surface]=source.input;
 if(surface==='state.pos.name')d.pos.name=source.input;
 if(surface==='state.inventory.components.custom_name'){
  // Preserve the actual stack(s), item/count and existing components. Never
  // fabricate a stone stack to make an empty/invalid baseline look qualified.
  d.inventory[0].components={...d.inventory[0].components,custom_name:source.input};
 }
 assert.equal(validateMessage('to_runtime',frame).ok,false,'one isolated native defect');
 return frame;
}
// Strict Connector.next rejects pending queries when the malformed state wins
// the result/event race. Preserve that refusal rather than disabling strict mode.
export function assertStateQueryOutcome(outcome,actual,frame){
 assert.equal(validateMessage('to_runtime',actual,{op:'mc.query'}).ok,true,'actual unmodified query result');
 assert.equal(validateMessage('to_runtime',frame).ok,false,'actual malformed state');
 if(outcome.value){assert.deepEqual(outcome.value,actual);return {status:'resolved'};}
 assert.ok(outcome.error instanceof Error,'query must resolve or explicitly reject');
 const message=outcome.error.message;
 assert.ok(message.startsWith('adapter sent an off-spec message: ')
  &&message.endsWith(`\n${JSON.stringify(frame)}`),'only the exact malformed-state strict rejection is admissible');
 return {status:'strict-state-rejection',message};
}
