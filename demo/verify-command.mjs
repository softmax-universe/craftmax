import {spawn} from 'node:child_process';
// Linux verifier commands own a process group until their deadline. Successful
// fixture launchers may intentionally leave daemons; only failed deadlines reap
// the whole group, even after the immediate child has already exited.
export function command(file,args,env,{cwd,capture=false,timeout=240000,grace=1000}={}) {
  return new Promise((yes,no)=>{
    const grouped=process.platform!=='win32';
    const p=spawn(file,args,{cwd,env,detached:grouped,stdio:capture?['ignore','pipe','pipe']:'inherit'});
    let out='',err='',expired=false,killTimer;
    p.stdout?.on('data',x=>out+=x);p.stderr?.on('data',x=>err+=x);
    const signal=name=>{
      try { if(grouped && p.pid)process.kill(-p.pid,name);else p.kill(name); }
      catch(e) { if(e.code!=='ESRCH')throw e; }
    };
    const timer=setTimeout(()=>{
      expired=true;signal('SIGTERM');
      // Neither exit nor close cancels escalation: an orphan can still retain
      // the process group's pipes. Settlement has its own bounded deadline.
      killTimer=setTimeout(()=>{
        signal('SIGKILL');p.stdout?.destroy();p.stderr?.destroy();
        no(Error(`${file} timed out after ${timeout}ms`));
      },grace);
    },timeout);
    const clear=()=>{clearTimeout(timer);clearTimeout(killTimer);};
    p.once('error',e=>{if(!expired){clear();no(e);}});
    p.once('close',(code,signal)=>{
      if(expired)return;
      clear();
      if(code===0)yes(out.trim());
      else no(Error(`${file} ${args.join(' ')} exited ${code??signal}${capture?`: ${err}`:''}`));
    });
  });
}
