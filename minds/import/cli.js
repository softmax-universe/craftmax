#!/usr/bin/env node
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {importMesh} from './index.js';
import {renderDesign} from '../design/render.js';
// Explicit owner-operated CLI, never invoked by the reducer or model port.
const [root,file,sizeText,out,hollowFlag,...extra]=process.argv.slice(2);
if(!root||!file||!sizeText||!out||extra.length||(hollowFlag!==undefined&&hollowFlag!=='--hollow')) {
  console.error('Usage: node minds/import/cli.js ROOT RELATIVE.obj|glb X,Y,Z OUTPUT_DIR [--hollow]');process.exitCode=2;
} else {
  try {
    const size=sizeText.split(',').map(Number),result=await importMesh({root:path.resolve(root),file,size,hollow:hollowFlag==='--hollow'});
    // Refuse existing destinations rather than overwrite an earlier revision.
    await mkdir(out,{recursive:false});
    await writeFile(path.join(out,'import.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    for(const f of renderDesign(result.artifact))await writeFile(path.join(out,`view-${f.azimuth}.png`),f.png,{flag:'wx'});
    console.log(JSON.stringify({revision:result.artifact.revision,cells:result.artifact.cells.length,output:path.resolve(out),draft:true}));
  } catch(error){console.error(error.message);process.exitCode=1;}
}
