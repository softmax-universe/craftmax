// Exact image/request/rubric-bound authored judgments. Not a general recognizer.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {renderDesign} from '../../minds/design/render.js';
import {createArtifact} from '../../minds/design/index.js';
import {RUBRIC} from './rubric.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function visualInput(request,cells){
 const a=createArtifact(cells.map(({x,y,z,block})=>({x,y,z,block})));
 const frames=renderDesign(a);
 return {frames,binding:{request,rubric:RUBRIC,views:frames.map(f=>({azimuth:f.azimuth,sha256:hash(f.png)}))}};
}
export function recordedVisual(request,cells,records=JSON.parse(readFileSync(new URL('./recordings/visual.json',import.meta.url)))){
 const input=visualInput(request,cells),key=hash(JSON.stringify(input.binding));
 const record=records.find(r=>r.key===key);
 if(!record)throw Error('missing exact image/request/rubric recording');
 return {...input,judgment:record.judgment};
}
export const visualKey=binding=>hash(JSON.stringify(binding));
