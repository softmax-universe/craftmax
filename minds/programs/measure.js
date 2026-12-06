// Host-side offline I/O, deliberately outside the pure interpreter.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseProgram} from './index.js';
const keys=(v,required,optional=[])=>v && typeof v==='object' && !Array.isArray(v)
 && required.every(k=>Object.hasOwn(v,k)) && Object.keys(v).every(k=>[...required,...optional].includes(k));
const text=v=>typeof v==='string' && v.trim().length>0 && v.length<=512 && !/[\x00-\x1f]/.test(v);
const valid=reply=>{try {parseProgram(reply);return true;} catch {return false;}};
const invalid=()=>{throw new TypeError('invalid measurement corpus');};

/** Pure scoring of declared recordings. Does not authenticate their provenance,
 * run a model, execute acts, or grade intent/kit/world correctness. */
export function measureCorpus(corpus) {
 if(!keys(corpus,['version','kind','records']) || corpus.version!==1
  || !['fixture','recorded-model'].includes(corpus.kind) || !Array.isArray(corpus.records)
  || !corpus.records.length || corpus.records.length>10000) invalid();
 const ids=new Set(),requests=new Set(),groups=new Map();
 for(const r of corpus.records) {
  if(!keys(r,['id','provenance','original'],['repair']) || !text(r.id) || ids.has(r.id)
   || typeof r.original!=='string' || (Object.hasOwn(r,'repair') && typeof r.repair!=='string')) invalid();
  ids.add(r.id);
  const p=r.provenance;
  if(!keys(p,['provider','model','size','source','captured_at','request_id'])
   || !['small','mid'].includes(p.size)
   || !['provider','model','source','request_id'].every(k=>text(p[k]))
   || typeof p.captured_at!=='string'
   || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(p.captured_at)
   || !Number.isFinite(Date.parse(p.captured_at))
   || new Date(p.captured_at).toISOString()!==p.captured_at.replace(/Z$/,p.captured_at.includes('.')?'Z':'.000Z')) invalid();
  const requestKey=JSON.stringify([p.provider,p.model,p.request_id]);
  if(requests.has(requestKey)) invalid(); requests.add(requestKey);
  const first=valid(r.original),attempt=Object.hasOwn(r,'repair');
  if(first && attempt) invalid(); // A repair is only meaningful after failed parsing.
  const repaired=attempt && valid(r.repair);
  const key=JSON.stringify([p.provider,p.model,p.size]);
  if(!groups.has(key)) groups.set(key,{provider:p.provider,model:p.model,size:p.size,total:0,first_pass:0,repair_attempted:0,repair_success:0,within_one_repair:0});
  const g=groups.get(key);g.total++;g.first_pass+=Number(first);g.repair_attempted+=Number(attempt);
  g.repair_success+=Number(repaired);g.within_one_repair+=Number(first||repaired);
 }
 const rows=[...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,g])=>({...g,
  first_pass_percent:100*g.first_pass/g.total,within_one_repair_percent:100*g.within_one_repair/g.total}));
 return {version:1,kind:corpus.kind,is_model_measurement:corpus.kind==='recorded-model',
  provenance_verification:'declared-only; source authenticity requires owner review',
  scope:'parse validity only; not intent, kit, safety or world-execution accuracy',
  coverage_complete:corpus.kind==='recorded-model' && ['small','mid'].every(s=>rows.some(g=>g.size===s)),groups:rows};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
 try {
  if(process.argv.length!==3) throw new Error();
  const file=await open(process.argv[2],constants.O_RDONLY | constants.O_NONBLOCK); let contents;
  try {
   const stat=await file.stat();if(!stat.isFile() || stat.size>16*1024*1024) throw new Error();
   // Bound the read itself, even if the file grows after stat.
   const buffer=Buffer.alloc(16*1024*1024+1);let offset=0;
   while(offset<buffer.length) {const {bytesRead}=await file.read(buffer,offset,buffer.length-offset,null);if(!bytesRead) break;offset+=bytesRead;}
   if(offset>16*1024*1024) throw new Error();contents=buffer.subarray(0,offset).toString('utf8');
  } finally {await file.close();}
  console.log(JSON.stringify(measureCorpus(JSON.parse(contents)),null,2));
 } catch {
  // Never echo corpus contents, replies or arbitrary exception messages.
  console.error('Cannot measure corpus: expected a valid, bounded corpus JSON file.');process.exitCode=1;
 }
}
