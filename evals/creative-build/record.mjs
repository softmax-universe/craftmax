// Explicit fixture authoring command; tests never regenerate evidence.
// These replies are authored, NOT captured model judgments.
import {mkdirSync,writeFileSync} from 'node:fs';
import {artifactFor,CASES,requestFor} from './cases.mjs';
import {visualInput,visualKey} from './visual.mjs';
import {gradeGeometry} from './rubric.mjs';
import {critiqueAction} from '../../minds/design/critique.js';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
const dir=new URL('./recordings/',import.meta.url);mkdirSync(dir,{recursive:true});
const records=[];
for(const id of CASES){
 const artifact=artifactFor(id),request=requestFor(id),grade=gradeGeometry(id,artifact.cells);
 const {binding}=visualInput(request,artifact.cells);
 records.push({key:visualKey(binding),binding,judgment:{provenance:'authored recorded reply; not live inference',recognized:id,pass:true,features:grade.features}});
 const {action}=critiqueAction(artifact,request,1);
 const reply={version:1,baseRevision:artifact.revision,decision:'accept',findings:[],revision:null};
 writeFileSync(new URL(`${recordingKey(action.payload)}.json`,dir),canonicalJSON({version:1,request:action.payload,reply})+'\n');
}
writeFileSync(new URL('visual.json',dir),JSON.stringify(records,null,2)+'\n');
