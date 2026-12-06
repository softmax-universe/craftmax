// @ts-check
// Pure product transition, including the host-owned follow acknowledgement.
// Randomness belongs to the caller's normalized input, never to replay.
import {smallJobsStep} from '../../minds/core/small-jobs.js';
export function smallJobsTransition(input,memory) {
  if(input.kind!=='small-jobs.input'||input.body!==memory.body||input.payload?.event?.body!==memory.body)
    throw Error('invalid small-job input');
  const {event,ack}=input.payload;
  if(ack!==null&&(typeof ack!=='string'||!ack.length||event.kind!=='job.start'||event.payload?.kind!=='follow'))
    throw Error('invalid small-job acknowledgement');
  const out=smallJobsStep(event,memory);
  if(ack!==null&&out.memory.job?.kind==='follow'&&out.memory.job.status==='running'&&!out.memory.stop)
    out.actions.unshift({kind:'mc.reply',body:input.body,correlation_id:ack,payload:{text:'I will follow you at a distance of 3 blocks.'}});
  return out;
}
