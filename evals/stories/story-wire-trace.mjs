// Preserve complete diagnostic chunks: the SDK stops appending at 4 MiB.
// Long stories must rotate BEFORE that bound, never infer missing receipts.
import fs from 'node:fs';
import path from 'node:path';
const CHUNK=1024*1024,SDK_CAP=4*CHUNK,MAX=64*CHUNK;
const size=file=>{try{return fs.statSync(file).size;}catch(e){if(e.code==='ENOENT')return 0;throw e;}};
const parts=file=>fs.readdirSync(path.dirname(file)).filter(n=>n.startsWith(path.basename(file)+'.part-')).sort().map(n=>path.join(path.dirname(file),n));
export function readStoryWireTrace(file){
 const files=[...parts(file),file];
 return files.flatMap(p=>size(p)?fs.readFileSync(p,'utf8').split('\n').filter(Boolean).map(JSON.parse):[]);
}
export function rotateStoryWireTrace(file){
 let failure,closed=false;
 const poll=()=>{
  if(failure||closed)return;
  try{
   const bytes=size(file),previous=parts(file);
   if(bytes>=SDK_CAP)throw Error('story wire trace reached SDK cap; evidence is incomplete');
   if(previous.reduce((n,p)=>n+size(p),bytes)>MAX)throw Error('story wire trace exceeds 64 MiB budget');
   if(bytes>=CHUNK)fs.renameSync(file,`${file}.part-${String(previous.length).padStart(6,'0')}`);
  }catch(e){failure=e;}
 };
 // Each writer owns its rotation on the same JS thread as SDK appendFileSync.
 // Recovery children are serial; their parent must not write this trace.
 const timer=setInterval(poll,100);timer.unref();
 return {poll,close(){poll();closed=true;clearInterval(timer);if(failure)throw failure;}};
}
