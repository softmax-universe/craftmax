// Test-only independent runtime process. Parent owns the external endpoint/world.
import {ObservedJobRuntime} from '../memory/recovery.js';
const config = await new Promise(resolve => process.once('message',resolve));
const {root,body,context,event,admission,kill} = config;
const rt = new ObservedJobRuntime(root,body,{authorize:() => true});
let saves = 0, dispatches = 0, follows = 0;
const die = (stage,index) => { if (kill?.stage === stage && kill.index === index) process.kill(process.pid,'SIGKILL'); };
const save = rt.store.save.bind(rt.store);
rt.store.save = s => {
  const index = ++saves; die('save-before',index);
  const committed = save(s); die('save-after',index); return committed;
};
rt.connect(admission);
if (!rt.snapshot().core.job) {
  rt.accept({kind:context.kind,body,payload:context.payload});
  rt.accept({...event,body});
}
const receive = () => new Promise(resolve => process.once('message',resolve));
try {
  for (let n = 0; n < 1500; n++) {
    await rt.drain(async action => {
      const index = ++dispatches; die('dispatch-before',index);
      const response = receive(); process.send({action});
      const receipt = await response;
      if (action.kind === 'mc.follow') follows++;
      die('receipt-before',index); return receipt;
    });
    const s = rt.snapshot();
    if (config.movementChunks && follows >= config.movementChunks) break;
    if (s.core.job?.status !== 'running' || !['owner-state','return-state'].includes(s.core.job.phase)) break;
    const response = receive(); process.send({state:true}); rt.observe(await response);
  }
  process.send({final:rt.snapshot(),saves,dispatches});
} catch (error) { process.send({error:error.stack}); process.exitCode = 1; }
process.disconnect();
