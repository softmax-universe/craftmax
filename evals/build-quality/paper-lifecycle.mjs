import {rm} from 'node:fs/promises';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

export async function until(fn,signal,ms=30000){
 const end=Date.now()+ms;
 while(Date.now()<end){
  signal?.throwIfAborted();
  const value=await fn();
  if(value)return value;
  await delay(50,undefined,{signal});
 }
 throw Error('Paper observation deadline');
}

const exec=promisify(execFile);

export function launchPaper(cwd,env){
 // The launcher and the background JVM share a private process group, even
 // if setup aborts before the launcher has written paper.pid.
 const child=spawn('bash',['demo/server.sh','up'],{cwd,env,detached:true,stdio:['ignore','inherit','inherit']});
 const ready=once(child,'exit').then(([code,signal])=>{
  if(code!==0)throw Error(`Paper startup exited: ${signal??code}`);
 });
 return {pid:child.pid,ready};
}

function signalGroup(pid,signal){
 try{process.kill(-pid,signal);return true;}
 catch(error){if(error.code==='ESRCH')return false;throw error;}
}

async function groupStopped(pid){
 if(!signalGroup(pid,0))return true;
 // Reaping an orphaned JVM is up to its parent. Zombies cannot write the world.
 const {stdout}=await exec('ps',['-A','-o','pgid=','-o','stat='],{timeout:5000});
 return !stdout.trim().split('\n').some(line=>{
  const [group,status]=line.trim().split(/\s+/);
  return Number(group)===pid&&!status.startsWith('Z');
 });
}

async function shutdownPaper(pid){
 if(!signalGroup(pid,'SIGTERM'))return;
 const deadline=Date.now()+30000;
 while(!(await groupStopped(pid))){
  if(Date.now()>=deadline){
   signalGroup(pid,'SIGKILL');
   await until(()=>groupStopped(pid),undefined,5000);
   return;
  }
  await delay(100);
 }
}

export function ownPaperFixture(f,shutdown=shutdownPaper){
 let closing;
 const handlers=new Map(['SIGINT','SIGTERM'].map(signal=>[signal,()=>{
  f.abort?.(new Error(`Paper runner interrupted: ${signal}`));
  close().then(()=>process.exit(signal==='SIGINT'?130:143),error=>{
   console.error('Paper interrupt cleanup failed:',error.message);process.exit(1);
  });
 }]));
 for(const [signal,handler] of handlers)process.once(signal,handler);
 function release(){for(const [signal,handler] of handlers)process.removeListener(signal,handler);}
 function close(){
  return closing??=(async()=>{
   f.closed=true;
   const clients=await Promise.allSettled([
    async()=>f.jobs?.close(),async()=>f.connector?.stop(),
    async()=>f.owner?.quit(),async()=>f.rcon?.close()
   ].map(dispose=>dispose()));
   if(f.launch?.pid)await shutdown(f.launch.pid);
   await rm(f.worldId,{recursive:true,force:true});
   release();
   const errors=clients.filter(result=>result.status==='rejected').map(result=>result.reason);
   if(errors.length)throw new AggregateError(errors,'Paper client teardown failed');
  })();
 }
 return close;
}

export async function setupPaperFixture(setup,close,signal){
 let abort;
 const aborted=new Promise((_,reject)=>{
  abort=()=>reject(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
 });
 try{
  signal.throwIfAborted();
  await Promise.race([Promise.resolve().then(setup),aborted]);
  signal.throwIfAborted();
 }catch(error){
  try{await close();}
  catch(cleanup){throw new AggregateError([error,cleanup],'Paper setup and teardown failed');}
  throw error;
 }finally{signal.removeEventListener('abort',abort);}
}
