import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {chmodSync,lstatSync,mkdtempSync,readFileSync,readdirSync,renameSync,
  rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {createConnection,createServer} from 'node:net';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

// Never signal a PID read from disk. A live owner accepts an authenticated local
// shutdown request and shuts down its own native child before exiting. ps is only
// used to discard dead/recycled PID records, not to authorize a kill.
function exists(pid) {
  try {process.kill(pid,0);return true;}
  catch(error){if(error.code==='ESRCH')return false;throw error;}
}
function identity(pid) {
  if(!exists(pid))return null;
  const result=spawnSync('ps',['-p',String(pid),'-o','stat=','-o','lstart='],{
    encoding:'utf8',timeout:1000,env:{...process.env,LC_ALL:'C',TZ:'UTC'}
  });
  if(result.error)throw result.error;
  if(result.status!==0 || !result.stdout.trim()) {
    if(!exists(pid))return null;
    throw Error(`Cannot inspect live PTT owner ${pid}; refusing unsafe takeover`);
  }
  const [state,...started]=result.stdout.trim().split(/\s+/);
  return state.includes('Z')?null:started.join(' ');
}
function nativeStillRunning(owner) {
  if(!owner.nativeExecutable)return false;
  const result=spawnSync('ps',['-axww','-o','command='],{encoding:'utf8',timeout:1000});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('Cannot inspect orphaned PTT native driver; refusing unsafe takeover');
  // Native has no arguments. Its per-launch private executable path is unique,
  // including after the shell unlinks the build on a force-killed companion.
  // Wait for EOF-driven shutdown rather than signalling any PID from disk.
  return result.stdout.split('\n').some(command=>command.trim()===owner.nativeExecutable);
}
function remove(path) {
  try {unlinkSync(path);}catch(error){if(error.code!=='ENOENT')throw error;}
}
function removeEmpty(path) {
  try {rmdirSync(path);}catch(error){if(!['ENOENT','ENOTEMPTY','EEXIST'].includes(error.code))throw error;}
}
function requestStop(owner) {
  return new Promise(resolveRequest=>{
    const socket=createConnection(owner.socket);
    const done=()=>{socket.destroy();resolveRequest();};
    socket.setTimeout(200,done);socket.on('error',done);socket.on('end',done);
    socket.on('connect',()=>socket.end(`${owner.token}\n`));
    socket.on('data',done);
  });
}
function readOwner(lockPath) {
  if(!lstatSync(lockPath).isDirectory())throw Error(`PTT lock is not a directory: ${lockPath}`);
  const names=readdirSync(lockPath);
  if(names.length!==1 || !/^[a-f0-9]{32}\.json$/.test(names[0]))return null;
  const marker=names[0],owner=JSON.parse(readFileSync(join(lockPath,marker),'utf8'));
  if(owner.token+'.json'!==marker || !Number.isSafeInteger(owner.pid) || owner.pid<1 ||
    typeof owner.started!=='string' || owner.socket!==join(dirname(lockPath),`cptt-${owner.token.slice(0,12)}.sock`)) {
    throw Error(`Invalid PTT lock owner: ${lockPath}`);
  }
  return {...owner,marker};
}

export async function acquireInstance({
  lockPath=join(process.env.TMPDIR || '/tmp','craftmax-ptt.pid'),
  timeoutMs=8000,onTakeover=()=>process.kill(process.pid,'SIGTERM'),nativeExecutable=null
}={}) {
  lockPath=resolve(lockPath);
  const token=randomBytes(16).toString('hex'),marker=token+'.json';
  const socketPath=join(dirname(lockPath),`cptt-${token.slice(0,12)}.sock`);
  // Publish a NONEMPTY directory in one rename. rmdir can then never remove a
  // successor. In particular, two stale cleaners only unlink the old UUID;
  // neither can delete a successor's marker or clobber it with old EXIT cleanup.
  const prepared=mkdtempSync(lockPath+'.new-');
  chmodSync(prepared,0o700);
  let owned=false,stopping=false,closed=false;
  const server=createServer(socket=>{
    socket.setTimeout(500,()=>socket.destroy());
    socket.on('error',()=>{});
    let input='';
    socket.on('data',chunk=>{
      input+=chunk;
      if(input.length>128){socket.destroy();return;}
      if(input===token+'\n' && owned){
        socket.end('stopping\n');
        if(!stopping){stopping=true;onTakeover();}
      }
    });
  });
  const release=()=>{
    if(closed)return;closed=true;
    process.removeListener('exit',release);
    server.close();
    // These paths contain this instance's random token, never a successor's.
    remove(socketPath);
    // Unexpected JS exits still close native stdin, but may precede its EOF
    // cleanup. Leave a stale record until the next launcher observes it gone.
    let nativePending=false;
    if(owned && nativeExecutable) {
      try {nativePending=nativeStillRunning({nativeExecutable});}catch{nativePending=true;}
    }
    if(owned && !nativePending){remove(join(lockPath,marker));removeEmpty(lockPath);}
    remove(join(prepared,marker));removeEmpty(prepared);
  };
  process.once('exit',release);
  try {
    const started=identity(process.pid);
    if(!started)throw Error('Cannot identify the PTT launcher process');
    writeFileSync(join(prepared,marker),JSON.stringify({pid:process.pid,started,token,socket:socketPath,nativeExecutable}),{mode:0o600,flag:'wx'});
    await new Promise((ok,fail)=>{server.once('error',fail);server.listen(socketPath,ok);});
    chmodSync(socketPath,0o600);
    const deadline=Date.now()+timeoutMs;
    while(true) {
      try {renameSync(prepared,lockPath);owned=true;return {release,lockPath,token};}
      catch(error){if(!['ENOTEMPTY','EEXIST'].includes(error.code))throw error;}
      if(Date.now()>=deadline)throw Error('Previous PTT session did not stop; refusing to start a second microphone/key listener');
      try {
        const owner=readOwner(lockPath);
        if(owner) {
          if(identity(owner.pid)!==owner.started){
            if(!nativeStillRunning(owner)) {
              remove(join(lockPath,owner.marker));removeEmpty(lockPath);
              remove(owner.socket);
            }
          } else await requestStop(owner);
        }
      } catch(error) {
        // Another contender or the old owner's EXIT handler may have removed
        // exactly the record we read. Unknown/corrupt locks fail closed.
        if(error.code!=='ENOENT')throw error;
      }
      await delay(30);
    }
  } catch(error){release();throw error;}
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  let ready=false,requested=false;
  const instance=await acquireInstance({nativeExecutable:process.env.CRAFTMAX_PTT_NATIVE,onTakeover:()=>{
    requested=true;
    if(ready)process.kill(process.pid,'SIGTERM');
  }});
  try {
    // The companion is the lock-owning process, not an orphanable subprocess.
    // A force-killed companion closes its native stdin; native also exits on EOF.
    await import('./companion.mjs');
    ready=true;
    if(requested)process.kill(process.pid,'SIGTERM');
  } catch(error){instance.release();throw error;}
}
