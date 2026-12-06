// Opt-in bounded wire evidence. Never record authentication values.
import {appendFileSync, statSync} from 'node:fs';
export function redact(value, secrets=[]) {
  if (typeof value === 'string') {
    for (const secret of secrets.filter(Boolean).sort((a,b)=>b.length-a.length)) {
      for(const form of [secret,JSON.stringify(secret).slice(1,-1)]) value=value.split(form).join('[REDACTED]');
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(v=>redact(v,secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[redact(k,secrets), /token|password|authorization|secret/i.test(k) ? '[REDACTED]' : redact(v,secrets)]));
  return value;
}
export function trace(direction, message, secrets=[]) {
  const path=process.env.CRAFTMAX_KIT_TRACE;
  if (!path) return;
  let size=0; try {size=statSync(path).size;} catch(e) {if(e.code!=='ENOENT') throw e;}
  if(size>=4*1024*1024) return;
  if(typeof message==='string') {try {message=JSON.parse(message);} catch { /* retain malformed frame text */ }}
  const record={pid:process.pid, time:new Date().toISOString(), direction, message:redact(message,secrets)};
  const line=JSON.stringify(record);
  appendFileSync(path,line.slice(0,65536)+'\n',{mode:0o600});
}
