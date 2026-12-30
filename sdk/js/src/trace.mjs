// Opt-in bounded wire evidence. Never record authentication values.
import {appendFileSync, statSync} from 'node:fs';
const LIMIT=4*1024*1024;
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
// A failed append may have written only a prefix. Never resume recording and
// present a later suffix as complete evidence. One fixed diagnostic per process
// contains no destination, payload, credentials or arbitrary filesystem error.
let unavailable=false;
export function trace(direction, message, secrets=[]) {
  const path=process.env.CRAFTMAX_KIT_TRACE;
  if (!path || unavailable) return;
  try { record(path,direction,message,secrets); }
  catch {
    unavailable=true;
    try {
      // A broken pipe is reported later as an 'error' event, outside this try.
      // Stay listening: an unhandled stream error would end the process.
      process.stderr.on('error',()=>{});
      process.stderr.write('{"type":"trace_unavailable","incomplete":true,"recordingDisabled":true}\n');
    }
    catch { /* Even a broken diagnostic destination cannot block control. */ }
  }
}
function record(path, direction, message, secrets) {
  let size=0; try {size=statSync(path).size;} catch(e) {if(e.code!=='ENOENT') throw e;}
  if(size>=LIMIT) return;
  if(typeof message==='string') {try {message=JSON.parse(message);} catch { /* retain malformed frame text */ }}
  const record={pid:process.pid, time:new Date().toISOString(), direction, message:redact(message,secrets)};
  const line=JSON.stringify(record)+'\n';
  const overflow=JSON.stringify({pid:process.pid,time:record.time,direction:'trace',
    message:{type:'trace_overflow',incomplete:true,limitBytes:LIMIT}});
  // Reserve a complete overflow record. Account for UTF-8 bytes, not JS code
  // units, and never slice serialized JSON (including large state frames).
  const remaining=LIMIT-size,overflowBytes=Buffer.byteLength(overflow)+1;
  if(Buffer.byteLength(line)+overflowBytes<=remaining) {
    appendFileSync(path,line,{mode:0o600});
  } else {
    if(overflowBytes>remaining)throw Error('trace has no room for overflow marker; evidence is incomplete');
    // Fill to the exact cap with JSON whitespace so existing size-based story
    // rotation guards still fail closed instead of accepting missing frames.
    appendFileSync(path,overflow+' '.repeat(remaining-overflowBytes)+'\n',{mode:0o600});
  }
}
