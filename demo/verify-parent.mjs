import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {supervise} from './verify-supervisor.mjs';

// Keep the existing bounded worker/fixture teardown alive if the CLI is killed.
// The private IPC pipe closes on parent death; no PID polling or shared registry.
export function superviseAttached({env=process.env,signal,...config}) {
 signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const child=fork(fileURLToPath(import.meta.url),[JSON.stringify(config)],{
   env,detached:true,stdio:['ignore','inherit','inherit','ipc'],execArgv:[],
  });
  const abort=()=>child.kill('SIGTERM');
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
  const clear=()=>signal?.removeEventListener('abort',abort);
  child.once('error',error=>{clear();reject(error);});
  child.once('close',(code,signal)=>{
   clear();if(code===0)resolve();else reject(Error(`verifier teardown child exited ${code??signal}`));
  });
 });
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
 const abort=new AbortController();
 const stop=()=>abort.abort(Error('verification parent disappeared or interrupted'));
 process.on('disconnect',stop);process.on('SIGTERM',stop);process.on('SIGINT',stop);
 if(!process.connected)stop();
 try {await supervise({...JSON.parse(process.argv[2]),env:process.env,signal:abort.signal});}
 catch(error) {console.error(`[verify] FAIL: ${error.stack}`);process.exitCode=1;}
 finally {
  process.off('disconnect',stop);process.off('SIGTERM',stop);process.off('SIGINT',stop);
  if(process.connected)process.disconnect();
 }
}
