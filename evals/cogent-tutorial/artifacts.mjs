import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
export const ARTIFACTS=['recording.jsonl','events.json','results.json'];
export function parseUploads(text='{}') {
  let value;
  try {value=JSON.parse(text);} catch {throw new Error('invalid EVAL_UPLOADS JSON');}
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('invalid EVAL_UPLOADS object');
  for (const [name,address] of Object.entries(value)) {
    if (!ARTIFACTS.includes(name)) throw new Error('unknown upload artifact');
    try {if (!['http:','https:'].includes(new URL(address).protocol)) throw 0;}
    catch {throw new Error('invalid upload URL');}
  }
  return value;
}
export function secretFilter(env=process.env) {
  const secrets=[];
  for (const [key,value] of Object.entries(env)) {
    if (value && /TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY|INFERENCE_KEY|EVAL_UPLOADS|TRACES_/i.test(key)) secrets.push(value);
  }
  try {
    for (const url of Object.values(JSON.parse(env.EVAL_UPLOADS ?? '{}'))) {
      secrets.push(url);
      for (const value of new URL(url).searchParams.values()) if (value) secrets.push(value);
    }
  } catch { /* The whole malformed config is still redacted. */ }
  const variants=[...new Set(secrets.flatMap(s=>[s,encodeURIComponent(s),JSON.stringify(s).slice(1,-1)]))].filter(Boolean).sort((a,b)=>b.length-a.length);
  return text=>variants.reduce((clean,secret)=>clean.split(secret).join('[secret]'),String(text));
}
export async function writeArtifacts(dir,{results,events,recording},redact) {
  await mkdir(dir,{recursive:true});
  const bodies={
    'results.json':JSON.stringify(results,null,2)+'\n',
    'events.json':JSON.stringify(events,null,2)+'\n',
    'recording.jsonl':recording.map(row=>JSON.stringify(row)).join('\n')+'\n'
  };
  for (const name of ARTIFACTS) await writeFile(join(dir,name),redact(bodies[name]),{mode:0o600});
}
export async function uploadArtifacts(dir,uploads,redact,{fetchImpl=fetch}={}) {
  const accepted=[];
  // Allowlist only; never upload fixture secrets/config, even on failure.
  for (const name of ARTIFACTS) {
    if (!uploads[name]) continue;
    const body=redact(await readFile(join(dir,name),'utf8'));
    try {
      const response=await fetchImpl(uploads[name],{method:'PUT',body,redirect:'error',signal:AbortSignal.timeout(15000)});
      await response.body?.cancel();
      if (!response.ok) throw 0;
      accepted.push(name);
    } catch {throw new Error(`upload failed: ${name}`);}
  }
  return accepted;
}
