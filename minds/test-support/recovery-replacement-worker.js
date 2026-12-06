// Kill after successor publication, before or during independent stop delivery.
import {ObservedJobRuntime} from '../memory/recovery.js';
import {configuration,endpoint,body} from './recovery-endpoint.js';
const {root,stage}=await new Promise(resolve=>process.once('message',resolve));
const rt=new ObservedJobRuntime(root,body,{authorize:()=>true}),c=configuration('collect'),ep=endpoint('collect');
rt.connect(c.admission);rt.accept({body,...c.context});rt.accept({...c.event,body});
let blocked=false;
rt.drain(a=>{
  if(a.kind==='mc.dig'){blocked=true;return new Promise(()=>{});}
  if(a.kind==='mc.stop'){
    if(stage==='delivering')process.kill(process.pid,'SIGKILL');
    return new Promise(()=>{});
  }
  return ep.apply(a);
});
while(!blocked)await new Promise(resolve=>setImmediate(resolve));
rt.accept({kind:'job.start',body,payload:{id:'durable-replacement',kind:'come',params:{}}});
if(stage==='published')process.kill(process.pid,'SIGKILL');
