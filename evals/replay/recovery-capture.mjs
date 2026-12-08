// Parent-owned tape and synchronous child mailboxes: no IPC flush assumption.
// Child publication and parent tape fsync both precede the host's memory/effects.
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {canonical,parseRow} from './mind.mjs';
import {StoryCapture,capturePath} from './story-capture.mjs';
const MAX=1024*1024;
function publish(file,value){
 const raw=canonical(value);if(Buffer.byteLength(raw)>MAX)throw Error('recovery observation size limit');
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function read(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);if(!s.isFile()||s.size>MAX)throw Error('invalid recovery mailbox');
  const b=Buffer.alloc(s.size+1),n=fs.readSync(fd,b,0,b.length,0);
  if(n!==s.size)throw Error('changed recovery mailbox');
  const row=parseRow(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b.subarray(0,n)));
  canonical(row);return row;
 }finally{fs.closeSync(fd);}
}
export function recoveryChildObserver(directory){
 let seq=0,fault=false;
 return (event,before,actual)=>{
  if(fault)throw Error('recovery capture unavailable');
  const n=++seq,request=path.join(directory,`${n}.json`),ack=path.join(directory,`${n}.ack`);
  try{
   // Atomic publication; parent never sees a partially written JSON document.
   publish(`${request}.tmp`,{seq:n,event,before,actual});fs.renameSync(`${request}.tmp`,request);
   const end=Date.now()+10000;
   while(!fs.existsSync(ack)){
    if(fs.existsSync(path.join(directory,'failed'))||Date.now()>end)throw Error('recovery capture barrier failed');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2);
   }
  }catch{
   fault=true;try{publish(path.join(directory,'child-failed'),{failed:true});}catch{}
   throw Error('recovery capture failed; no further effects dispatched');
  }
 };
}
export function recoveryCapture(tapePath){
 if(tapePath!==undefined)tapePath=capturePath(tapePath);
 let tape,fault,closed=false;
 const runs=[];
 const fail=()=>{
  fault=Error('recovery capture failed; no further effects dispatched');tape?.invalidate();
  for(const r of runs){try{if(!fs.existsSync(path.join(r.directory,'failed')))publish(path.join(r.directory,'failed'),{failed:true});}catch{}}
 };
 const drain=r=>{
  if(fault)return;
  try{
   if(fs.existsSync(path.join(r.directory,'child-failed')))throw Error('child capture failed');
   const file=path.join(r.directory,`${r.seq+1}.json`);
   if(!fs.existsSync(file))return;
   const row=read(file),{event,before,actual}=row;
   if(row.seq!==r.seq+1||!isDeepStrictEqual(Object.keys(row).sort(),['actual','before','event','seq']))throw Error('recovery observation gap');
   if(!r.seq){
    if(event.kind!=='recovery.initialize'||!isDeepStrictEqual(before,{body:event.body}))throw Error('missing real runtime initialization');
   }else if(event.kind==='recovery.initialize'||!isDeepStrictEqual(before,r.memory))throw Error('recovery checkpoint discontinuity');
   tape??=new StoryCapture(tapePath,{body:event.body,initialMemory:{body:event.body},mind:'product-recovery'});
   const expected=tape.advance(event);
   if(!isDeepStrictEqual(expected,actual))throw Error('recovery output mismatch');
   r.memory=structuredClone(actual.memory);r.seq++;
   publish(path.join(r.directory,`${r.seq}.ack`),{seq:r.seq});
  }catch{fail();}
 };
 return {
  begin(){
   if(tapePath===undefined)return undefined;
   if(closed||fault)throw Error('recovery capture unavailable');
   const directory=fs.mkdtempSync(path.join(path.dirname(tapePath),'.recovery-mailbox-'));fs.chmodSync(directory,0o700);
   const r={directory,seq:0,memory:null,timer:null};runs.push(r);
   r.timer=setInterval(()=>drain(r),2);
   return {directory,close(){clearInterval(r.timer);drain(r);if(fault)throw fault;}};
  },
  finish(){
   if(closed)return;closed=true;
   for(const r of runs){clearInterval(r.timer);drain(r);}
   try{if(fault)throw fault;tape?.finish();}
   finally{for(const r of runs)fs.rmSync(r.directory,{recursive:true,force:true});}
  },
  info:()=>tape?.info()??(tapePath!==undefined?{status:fault?'invalid':'incomplete'}:undefined)
 };
}
