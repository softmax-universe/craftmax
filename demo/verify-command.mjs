import {spawn} from 'node:child_process';
// Deadline/cancellation owns the Linux process group, including orphaned pipes.
// Successful fixture launchers may intentionally leave their managed daemons.
export function command(file,args,env,{cwd,capture=false,timeout=240000,grace=1000,signal,ownGroup=true}={}) {
  return new Promise((yes,no)=>{
    signal?.throwIfAborted();
    const grouped=ownGroup && process.platform!=='win32';
    const p=spawn(file,args,{cwd,env,detached:grouped,stdio:capture?['ignore','pipe','pipe']:'inherit'});
    let out='',err='',stopping=false,killTimer;
    p.stdout?.on('data',x=>out+=x);p.stderr?.on('data',x=>err+=x);
    const send=name=>{
      try { if(grouped && p.pid)process.kill(-p.pid,name);else p.kill(name); }
      catch(e) { if(e.code!=='ESRCH')throw e; }
    };
    const clear=()=>{clearTimeout(timer);clearTimeout(killTimer);signal?.removeEventListener('abort',abort);};
    const stop=reason=>{
      if(stopping)return;stopping=true;
      send('SIGTERM');
      // Immediate-child exit must not cancel escalation for surviving members.
      killTimer=setTimeout(()=>{
        send('SIGKILL');p.stdout?.destroy();p.stderr?.destroy();clear();no(reason);
      },grace);
    };
    const abort=()=>stop(signal.reason ?? Error('verification interrupted'));
    const timer=setTimeout(()=>stop(Error(`${file} timed out after ${timeout}ms`)),timeout);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
    p.once('error',e=>{if(!stopping){clear();no(e);}});
    p.once('close',(code,signal)=>{
      if(stopping)return;
      clear();
      if(code===0)yes(out.trim());
      else no(Error(`${file} ${args.join(' ')} exited ${code??signal}${capture?`: ${err}`:''}`));
    });
  });
}
