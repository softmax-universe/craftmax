// Validate operator authorization before fixture() acquires or mutates anything.
import { isAbsolute, join } from 'node:path';
import { realpathSync, statSync, readFileSync, readdirSync, readlinkSync, openSync, closeSync, unlinkSync, constants } from 'node:fs';
export function requireDisposable(env) {
  // Fixture config/proxy URLs can override MC_HOST. These destructive exams
  // support only the pinned direct-loopback demo fixture, never arbitrary configs.
  if(env.CRAFTMAX_PROXY_URL||env.CRAFTMAX_CONFIG
    ||env.CRAFTMAX_JOBS_DISPOSABLE!=='yes'||!env.CRAFTMAX_STATE||!isAbsolute(env.CRAFTMAX_STATE)
    ||!['127.0.0.1','localhost','::1'].includes(env.MC_HOST)
    ||!['MC_PORT','RCON_PORT','ADAPTER_PORT'].every(k=>/^\d+$/.test(env[k]??'')&&Number(env[k])>=1024&&Number(env[k])<=65535))
    throw new Error('saved job suite requires CRAFTMAX_JOBS_DISPOSABLE=yes, absolute CRAFTMAX_STATE and explicit loopback MC_HOST/MC_PORT/RCON_PORT/ADAPTER_PORT without endpoint/config overrides; only authorize an owned disposable server');
}

// Every isolated saved-world exam shares this lease. Resolve aliases first so
// two directory spellings cannot concurrently reset the same fixed plot.
export function acquireDisposableLease(env) {
  requireDisposable(env);
  if(process.platform==='linux')verifyOwnedReference(env);
  const state=realpathSync(env.CRAFTMAX_STATE),stat=statSync(state);
  if(!stat.isDirectory()||stat.uid!==process.getuid())throw Error('owned fixture directory required');
  const path=join(state,'isolated-exam.lock');
  const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
  return ()=>{try{closeSync(fd);}finally{unlinkSync(path);}};
}

// Linux-only replay qualification: bind state to the actual owned Paper process
// AND all listening endpoints. Copying properties/pid to another owned directory
// must not authorize resetting somebody else's loopback server.
export function verifyOwnedReference(env) {
  requireDisposable(env);
  if(process.platform!=='linux')throw Error('reference-world replay requires Linux process ownership proof');
  const state=realpathSync(env.CRAFTMAX_STATE);
  const pid=readFileSync(join(state,'paper.pid'),'utf8').trim();
  if(!/^[1-9][0-9]*$/.test(pid))throw Error('invalid reference pid');
  const proc=`/proc/${pid}`;
  if(statSync(proc).uid!==process.getuid()||realpathSync(join(proc,'cwd'))!==join(state,'paper'))throw Error('reference state does not own process');
  const sockets=new Set(readdirSync(join(proc,'fd')).flatMap(fd=>{
    try{const m=readlinkSync(join(proc,'fd',fd)).match(/^socket:\[([0-9]+)\]$/);return m?[m[1]]:[];}catch{return [];}
  }));
  const rows=['tcp','tcp6'].flatMap(file=>readFileSync(join(proc,'net',file),'utf8').trim().split('\n').slice(1).map(row=>row.trim().split(/\s+/)));
  for(const key of ['PAPER_MC_PORT','RCON_PORT','ADAPTER_PORT'])if(!rows.some(row=>row[3]==='0A'&&parseInt(row[1].split(':')[1],16)===Number(env[key==='PAPER_MC_PORT'?(env.PAPER_MC_PORT?key:'MC_PORT'):key])&&sockets.has(row[9])))throw Error('reference process does not own endpoint');
}
