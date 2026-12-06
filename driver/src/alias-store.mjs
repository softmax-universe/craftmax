// @ts-check
// Product alias data only. No legacy reducer, outbox, actions or replay API.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const nameOK=n=>typeof n==='string'&&/^[a-z][a-z0-9_-]{0,47}$/.test(n);
const posOK=p=>p&&Object.keys(p).sort().join(',')==='x,y,z'&&Object.values(p).every(Number.isSafeInteger);
const sync=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
export class AliasStore {
 #dir;
 constructor(root,owner,body){
  const base=`${root}-aliases`;
  const digest=createHash('sha256').update(JSON.stringify([owner,body])).digest('hex');
  this.#dir=path.join(base,digest);fs.mkdirSync(this.#dir,{recursive:true,mode:0o700});
  for(const dir of [base,this.#dir]){const s=fs.lstatSync(dir);if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0)throw Error('unsafe alias directory');}
 }
 snapshot(){
  const places=Object.create(null),files=fs.readdirSync(this.#dir).filter(f=>f.endsWith('.json'));
  if(files.length>32)throw Error('alias capacity exhausted');
  for(const file of files){
   const name=file.slice(0,-5);if(!nameOK(name))throw Error('invalid alias file');
   const full=path.join(this.#dir,file),s=fs.lstatSync(full);
   if(!s.isFile()||s.isSymbolicLink()||s.size>256||(s.mode&0o077)!==0)throw Error('unsafe alias file');
   const value=JSON.parse(fs.readFileSync(full,'utf8'));if(!posOK(value))throw Error('invalid alias position');places[name]=value;
  }
  return {places};
 }
 rememberInstruction(name,pos){
  if(!nameOK(name)||!posOK(pos))throw Error('invalid alias');
  const {places}=this.snapshot();if(!Object.hasOwn(places,name)&&Object.keys(places).length>=32)throw Error('alias capacity exhausted');
  const temp=path.join(this.#dir,`.pending-${randomUUID()}`),fd=fs.openSync(temp,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(pos)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  // One alias per atomic file: no read/modify/write of other alias names and
  // nothing from the checkpoint can dispatch a physical action or old speech.
  fs.renameSync(temp,path.join(this.#dir,`${name}.json`));sync(this.#dir);
 }
}
