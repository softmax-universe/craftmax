import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compileDesign} from '../../minds/design/index.js';
import {renderDesign} from '../../minds/design/render.js';
import {FIGURES,checkFigure} from './rubric.mjs';
import assert from 'node:assert/strict';

const root=new URL('./',import.meta.url);
export const loadFigure=name=>JSON.parse(readFileSync(new URL(`fixtures/${name}.json`,root),'utf8'));
export function evaluateFigures({writeGoldens=false}={}) {
  const results=[];
  if(writeGoldens)mkdirSync(new URL('goldens/',root),{recursive:true});
  for(const name of FIGURES) {
    const artifact=compileDesign(loadFigure(name)),result=checkFigure(name,artifact),frames=renderDesign(artifact);
    for(const frame of frames) {
      const url=new URL(`goldens/${name}-${frame.azimuth}.png`,root);
      if(writeGoldens)writeFileSync(url,frame.png);
      else assert.deepEqual(frame.png,new Uint8Array(readFileSync(url)),`${name} ${frame.azimuth} render golden`);
    }
    results.push({...result,views:frames.length,goldens:writeGoldens?'written':'pass'});
  }
  return results;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]) {
  assert.ok(process.argv.slice(2).every(a=>a==='--write-goldens'),'only --write-goldens is supported');
  console.log(JSON.stringify(evaluateFigures({writeGoldens:process.argv.includes('--write-goldens')}),null,2));
}
