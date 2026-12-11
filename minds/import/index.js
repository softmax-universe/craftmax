import {open,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {parseOBJ} from './parse-obj.js';
import {parseGLB} from './parse-glb.js';
import {voxelize} from './voxelize.js';
export {nearestBlock} from './voxelize.js';
export const IMPORT_LIMITS=Object.freeze({fileBytes:8*1024*1024,totalBytes:16*1024*1024,files:32,triangles:8192,milliseconds:5000});
function components(name) {
  if(typeof name!=='string'||name.length>1024||!name||name.includes('\\')||name.includes(':')||name.includes('%')||name.includes('\0')||path.isAbsolute(name))throw new TypeError('local relative file path required');
  const parts=name.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'))throw new TypeError('path traversal refused');
  return parts;
}
// Host I/O boundary. Linux descriptor-relative directory walks prevent ancestor
// rename/symlink swaps; no parser ever receives a general filesystem/network API.
// Fail closed rather than emulate openat using racy pathname-only checks.
export async function importMesh({root,file,size,hollow=false}) {
  const parts=components(file);
  if(!Array.isArray(size)||size.length!==3||size.some(n=>!Number.isInteger(n)||n<1||n>128)||size.reduce((a,b)=>a*b,1)>4096)throw new RangeError('requested size must bound 1..4096 cells');
  if(typeof hollow!=='boolean')throw new TypeError('hollow must be boolean');
  if(process.platform!=='linux')throw new Error('secure local mesh import requires Linux descriptor-relative filesystem support');
  if(typeof root!=='string'||!path.isAbsolute(root))throw new TypeError('authorized absolute input root required');
  const base=await realpath(root),dir=await open(base,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  const started=performance.now();let bytes=0,files=0;
  const budget={check(){if(performance.now()-started>IMPORT_LIMITS.milliseconds)throw new RangeError('mesh time cap exceeded');}};
  async function read(parts) {
    budget.check();if(++files>IMPORT_LIMITS.files)throw new RangeError('mesh file count cap');
    let parent=dir;const handles=[];
    try {
      for(const p of parts.slice(0,-1)) {
        parent=await open(`/proc/self/fd/${parent.fd}/${p}`,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);handles.push(parent);
      }
      const f=await open(`/proc/self/fd/${parent.fd}/${parts.at(-1)}`,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);handles.push(f);
      const stat=await f.stat();
      if(!stat.isFile())throw new TypeError('mesh resource must be a regular file');
      if(stat.size>IMPORT_LIMITS.fileBytes||bytes+stat.size>IMPORT_LIMITS.totalBytes)throw new RangeError('mesh byte cap');
      // Fixed-size read: a growing input cannot force unbounded readFile allocation.
      const data=Buffer.alloc(stat.size+1);let n=0;
      while(n<data.length){budget.check();const r=await f.read(data,n,data.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
      const after=await f.stat();
      if(n!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)throw new TypeError('mesh resource changed during read');
      bytes+=n;budget.check();return data.subarray(0,n);
    } finally {for(const h of handles.reverse())await h.close();}
  }
  try {
    const ext=path.extname(file).toLowerCase();
    if(!['.obj','.glb'].includes(ext))throw new TypeError('only local .obj or .glb supported');
    const input=await read(parts);
    const readResource=name=>read([...parts.slice(0,-1),...components(name)]);
    const triangles=await (ext==='.obj'?parseOBJ:parseGLB)(input,readResource,budget);
    const result=voxelize(triangles,{size,hollow},budget);
    return {...result,report:{...result.report,format:ext.slice(1),inputBytes:bytes,inputFiles:files}};
  } finally {await dir.close();}
}
