// Offline protocol fixtures only: neither geometry nor replies are provider evidence.
import {readFileSync} from 'node:fs';
import {captureScan} from './capture.mjs';
import {checkCapture} from './checks.mjs';
import {promptSet} from './prompts.mjs';
import {defaultPanel,dimensions} from './judge-policy.mjs';
import {makeRequest,recordedJudgePort} from './judge.mjs';
import {digest,key} from './scan.mjs';

const read=name=>JSON.parse(readFileSync(new URL(`./calibration/${name}.json`,import.meta.url),'utf8'));
const provenance='authored scripted replies, not observed provider responses';
export const RECORDED_CASES=Object.freeze(['cow','castle-tower','tree']);

function towerCells(){
  const cells=[];
  // Hollow five-wide masonry shaft, a two-high south entrance, and a roof deck.
  for(let y=1;y<=8;y++)for(let z=3;z<=7;z++)for(let x=3;x<=7;x++){
    const wall=x===3||x===7||z===3||z===7;
    if(!wall&&y!==8)continue;
    if(x===5&&z===7&&y<=2)continue;
    cells.push({x,y,z,block:y===1?'minecraft:cobblestone':'minecraft:stone_bricks'});
  }
  // Alternating merlons leave visible crenels on all four sides of the deck.
  for(let z=3;z<=7;z+=2)for(let x=3;x<=7;x+=2){
    if(x===5&&z===5)continue;
    cells.push({x,y:9,z,block:'minecraft:stone_bricks'});
  }
  return cells;
}

export function referenceForCase(id){
  if(id==='castle-tower')return {expected:towerCells()};
  if(['cow','tree','cottage'].includes(id))return {expected:read(`reference-${id}`).expected};
  throw new RangeError(`no authored helper fixture for case: ${id}`);
}

function towerFixture(){
  const {expected}=referenceForCase('castle-tower');
  const region={min:{x:0,y:1,z:0},max:{x:11,y:12,z:11}};
  const bounds={min:{x:-1,y:0,z:-1},max:{x:12,y:13,z:12}};
  const occupied=new Map(expected.map(p=>[key(p),p.block])),before=[],after=[];
  for(let y=0;y<=13;y++)for(let z=-1;z<=12;z++)for(let x=-1;x<=12;x++){
    const block=y===0?'minecraft:stone':'minecraft:air';
    before.push({x,y,z,block});after.push({x,y,z,block:occupied.get(key({x,y,z}))??block});
  }
  return {region,groundY:0,expected,before:{bounds,blocks:before},after:{bounds,blocks:after},completion:'done',
    receipts:[{id:'authored-castle-tower',result:{status:'done',evidence:{changed:expected.map(({block,...pos})=>({pos,from:'minecraft:air',to:block}))}}}]};
}

export function paperJudgePort(){
  const fixture=towerFixture(),caseSpec=promptSet.cases.find(c=>c.id==='castle-tower');
  if(!checkCapture(fixture,caseSpec).pass)throw new Error('invalid authored tower fixture');
  const capture=captureScan(fixture.after,fixture.region);
  const records=read('judge-replies').records;
  const reasons={
    recognizability:'Authored fixture: the tall masonry shaft and crenellated crown depict a castle tower.',
    proportions:'Authored fixture: the shaft rises above its compact five-block footprint.',
    consistency:'Authored fixture: four connected walls support a complete roof deck and crown.',
    detail:'Authored fixture: the south doorway and alternating merlons provide intentional detail.',
    materials:'Authored fixture: cobblestone footing and stone-brick walls use a masonry palette.',
    appeal:'Authored fixture: the compact tower has a regular silhouette with a crenellated top.'
  };
  // Build exact, capture-bound recordings, never a fallback that grades arbitrary images.
  // Default panel IDs satisfy the frozen harness contract; no provider was called.
  for(const judge of defaultPanel)for(const layer of ['recognition','rubric']){
    const request=makeRequest(layer,judge,[capture],layer==='rubric'?caseSpec.request:null);
    const reply=layer==='recognition'?{binding:request.binding,guesses:['castle tower']}:
      {binding:request.binding,scores:Object.fromEntries(dimensions.map(d=>[d,{score:4,reason:reasons[d]}]))};
    records.push({requestDigest:digest(request),reply});
  }
  return {...recordedJudgePort(records),provenance};
}
