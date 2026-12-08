// Actual disposable runtime process. No raw send callback or reducer injection.
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {recoveryChildObserver} from '../replay/recovery-capture.mjs';
const [body,mode,json]=process.argv.slice(2),options=JSON.parse(json);
const session=await new AgentSession().connect();
try{
 const end=Date.now()+10000;
 while(!session.helpers.has(body)){
  if(Date.now()>end)throw Error('body unavailable on recovered route');
  await session.events({wait_s:0.1});
 }
 const host=await session.createRecoverableBuildHost(body,{...options.admission,
  observeTransition:options.captureDirectory?recoveryChildObserver(options.captureDirectory):undefined});
 const result=mode==='start'?await host.start(options.job):await host.resume();
 if(result.status!=='done')throw Error(`build did not complete: ${JSON.stringify(result)}`);
 process.send?.({done:true,snapshot:host.snapshot()});
 await host.close();
}catch(e){process.send?.({error:e.message});process.exitCode=1;}
finally{session.close();}
