import {spawn} from 'node:child_process';
// Owned verifier commands must fail at their deadline even if termination exits 0.
export function command(file,args,env,{cwd,capture=false,timeout=240000,grace=1000}={}) {
  return new Promise((yes,no)=>{
    const p=spawn(file,args,{cwd,env,stdio:capture?['ignore','pipe','pipe']:'inherit'});
    let out='',err='',expired=false,killTimer;
    p.stdout?.on('data',x=>out+=x);p.stderr?.on('data',x=>err+=x);
    const timer=setTimeout(()=>{
      expired=true;p.kill('SIGTERM');
      killTimer=setTimeout(()=>p.kill('SIGKILL'),grace);
    },timeout);
    const clear=()=>{clearTimeout(timer);clearTimeout(killTimer);};
    p.once('error',e=>{clear();no(e);});
    p.once('close',(code,signal)=>{
      clear();
      if(expired)no(Error(`${file} timed out after ${timeout}ms`));
      else if(code===0)yes(out.trim());
      else no(Error(`${file} ${args.join(' ')} exited ${code??signal}${capture?`: ${err}`:''}`));
    });
  });
}
