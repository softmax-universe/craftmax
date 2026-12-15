// Authored protocol qualification only; never a live-model quality result.
import {plannedPaperPort} from './planned-paper-port.mjs';
import {createArtifact} from '../../minds/design/index.js';
import {RECORDED_CASES,referenceForCase} from './paper-fixtures.mjs';
export {RECORDED_CASES};
export function recordedPaperPort({partialDoneControl=false}={}){
 const artifactFor=id=>createArtifact(referenceForCase(id).expected.map(p=>({x:p.x,y:p.y-1,z:p.z,block:p.block})));
 return plannedPaperPort({mode:'authored-recorded-paper',partialDoneControl,
  stock:({sample})=>{
   if(!RECORDED_CASES.includes(sample.caseId))throw Error('no authored helper fixture for case');
   const counts={};for(const p of artifactFor(sample.caseId).cells)counts[p.block]=(counts[p.block]??0)+1;return counts;
  },
  plan:async({caseSpec})=>({artifact:artifactFor(caseSpec.id)})
 });
}
