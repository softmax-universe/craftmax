import {command} from './verify-command.mjs';
// A process boundary is deliberate: an in-process launch/observation Promise
// cannot be cancelled reliably. The supervisor owns the worker group and always
// shuts down the exact fixture state after that group has settled or been killed.
export async function supervise({worker,shutdown,env,cwd,signal,timeout=480000,grace=10000}) {
  let failed;
  try {await command(worker.file,worker.args,env,{cwd,signal,timeout,grace,cleanupOnExit:true});}
  catch(error) {failed=error;}
  try {await command(shutdown.file,shutdown.args,env,{cwd,timeout:120000,grace:1000});}
  catch(error) {throw new AggregateError([...(failed?[failed]:[]),error],'supervised verifier teardown failed');}
  if(failed)throw failed;
}
