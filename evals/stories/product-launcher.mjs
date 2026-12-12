// Bounded process-group custody for the disposable GOL01 launcher only.
import {spawn} from 'node:child_process';
export function runProductLauncher(file,args,{cwd,env,signal,timeout=540000,killGraceMs=1000,maxOutput=1024*1024}={}){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const child=spawn(file,args,{cwd,env,detached:true,stdio:['ignore','pipe','pipe']});
  let output='',bytes=0,failure,settled=false,escalation;
  const kill=signal=>{try{process.kill(-child.pid,signal);}catch(e){if(e.code!=='ESRCH')failure??=e;}};
  const finish=code=>{
   if(settled)return;settled=true;clearTimeout(timer);clearTimeout(escalation);
   signal?.removeEventListener('abort',abort);child.stdout.destroy();child.stderr.destroy();
   if(failure||code!==0)reject(failure??Error(`launcher exit ${code}\n${output}`));else resolve(output);
  };
  const stop=reason=>{
   if(failure||settled)return;failure=reason;kill('SIGTERM');
   escalation=setTimeout(()=>{kill('SIGKILL');finish(null);},killGraceMs);
  };
  const collect=data=>{
   if(failure||settled)return;
   const remaining=maxOutput-bytes;output+=data.subarray(0,remaining).toString();bytes+=Math.min(data.length,remaining);
   if(data.length>remaining)stop(Error('launcher output budget'));
  };
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  const abort=()=>stop(signal.reason??Error('launcher aborted'));
  const timer=setTimeout(()=>stop(Error('launcher deadline')),timeout);
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  child.once('error',e=>{failure??=e;finish(null);});
  child.once('close',code=>{
   // A shell can exit on TERM while its children retain pipe handles. close
   // waits for those pipes; the escalation timer also kills the whole group.
   if(failure)kill('SIGKILL');finish(code);
  });
 });
}
