// Snapshot-only planning. No clock, I/O, reachability or execution authority.
import {buildBlock,buildPosition,cell,cellKey,expandBuild} from './build-shapes.js';
export const terrainSupport = b => buildBlock(b) || ['bedrock','sandstone','red_sandstone','obsidian','crying_obsidian','granite','diorite','andesite','tuff','calcite','end_stone','basalt','blackstone','sand','red_sand','gravel','terracotta','clay','snow_block','packed_ice','blue_ice'].some(n=>b===`minecraft:${n}`);
export const supported = (p,blocks) => blocks.some(b=>terrainSupport(b.block) && Math.abs(b.pos.x-p.x)+Math.abs(b.pos.y-p.y)+Math.abs(b.pos.z-p.z)===1);
const nonSolid = b => ['air','cave_air','void_air','water','lava','short_grass','tall_grass','snow'].some(n=>b===`minecraft:${n}`);
const revision = v => typeof v==='string' && v.length>0 && v.length<=128;
const fresh = s => s?.fresh===true && revision(s.revision);
const canonical = v => JSON.stringify(normalize(v));
const normalize = v => Array.isArray(v)?v.map(normalize):v&&typeof v==='object'
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v;
const sorted = counts => Object.fromEntries(Object.entries(counts).sort(([a],[b])=>a<b?-1:a>b?1:0));
const add = (counts,b,n=1) => {counts[b]=(counts[b]??0)+n;};
const neighbors = p => [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].map(([x,y,z])=>({x:p.x+x,y:p.y+y,z:p.z+z}));
function cellsChecked(cells,palette=true) {
  if(!Array.isArray(cells)||cells.length<1||cells.length>4096
    ||cells.some(p=>!p||!buildPosition(cell(p))||(palette?!buildBlock(p.block):typeof p.block!=='string'||!/^minecraft:[a-z][a-z0-9_]{0,127}$/.test(p.block)))
    ||new Set(cells.map(cellKey)).size!==cells.length)throw new TypeError('invalid build cells');
  return cells.map(p=>({...cell(p),block:p.block}));
}
function observations(survey) {
  const map=new Map();
  if(!fresh(survey)||!Array.isArray(survey.cells)||survey.cells.length>28672)return map;
  for(const p of survey.cells) {
    if(!p||!buildPosition(cell(p))||typeof p.block!=='string'||!/^minecraft:[a-z][a-z0-9_]{0,127}$/.test(p.block)||map.has(cellKey(p)))return new Map();
    map.set(cellKey(p),p.block);
  }
  return map;
}
const known = b => terrainSupport(b)||nonSolid(b);
export function verifyBuild(cells,survey) {
  cells=cellsChecked(cells);const observed=observations(survey);
  const out={total:cells.length,correct:0,missing:0,wrong:0,unknown:0,pct:0};
  for(const p of cells) {
    const b=observed.get(cellKey(p));
    if(b===undefined)out.unknown++;
    else if(b===p.block)out.correct++;
    else if(b==='minecraft:air'||b==='minecraft:cave_air'||b==='minecraft:void_air')out.missing++;
    else out.wrong++;
  }
  out.pct=100*out.correct/out.total;return out;
}
export function billOfMaterials(cells,survey,stock) {
  cells=cellsChecked(cells,false);const observed=observations(survey);
  const needs={},alreadyCorrect={},remaining={},available={},fromStock={},missing={};
  let unknownCells=0;
  for(const p of cells) {
    add(needs,p.block);
    if(observed.get(cellKey(p))===p.block)add(alreadyCorrect,p.block);
    else {add(remaining,p.block);if(!observed.has(cellKey(p)))unknownCells++;}
  }
  const stockKnown=!!(fresh(stock)&&Array.isArray(stock.items)&&stock.items.length<=4096
    &&stock.items.every(s=>s&&typeof s.item==='string'&&/^minecraft:[a-z][a-z0-9_]{0,127}$/.test(s.item)&&Number.isSafeInteger(s.count)&&s.count>=0&&s.count<=262144));
  if(stockKnown)for(const s of stock.items)add(available,s.item,s.count);
  for(const [b,n] of Object.entries(remaining)) {
    fromStock[b]=stockKnown?Math.min(n,available[b]??0):null;
    missing[b]=stockKnown?Math.max(0,n-(available[b]??0)):null;
  }
  return {needs:sorted(needs),alreadyCorrect:sorted(alreadyCorrect),remaining:sorted(remaining),
    fromStock:sorted(fromStock),missing:sorted(missing),stockKnown,unknownCells};
}
// Geometric support witness, not an executor schedule: held stacks, observed
// routes and runtime refusals can change actual placement order.
export function simulateOrder(cells,survey,source={x:0,y:0,z:0}) {
  cells=cellsChecked(cells);if(!buildPosition(source))throw new TypeError('invalid planning source');
  const observed=observations(survey),targets=new Set(cells.map(cellKey));
  // Require explicit evidence for targets and their outside boundary. Missing or
  // unclassified blocks cannot prove either air or an unsupported component.
  const evidence=cells.flatMap(p=>[p,...neighbors(p).filter(q=>!targets.has(cellKey(q)))]);
  const complete=evidence.every(p=>known(observed.get(cellKey(p))));
  const solid=new Set([...observed].filter(([,b])=>terrainSupport(b)).map(([k])=>k));
  const correct=cells.filter(p=>observed.get(cellKey(p))===p.block);
  const pending=new Map(cells.filter(p=>observed.get(cellKey(p))!==p.block).map(p=>[cellKey(p),p]));
  const air=p=>observed.get(cellKey(p))==='minecraft:air';
  const order=[],conflicts=[...pending.values()].filter(p=>observed.has(cellKey(p))&&!air(p));
  const frontier=new Map([...pending].filter(([,p])=>air(p)&&neighbors(p).some(q=>solid.has(cellKey(q)))));
  let at=source;
  const distance=p=>(p.x-at.x)**2+(p.y-at.y)**2+(p.z-at.z)**2;
  const compare=(a,b)=>a.y-b.y||distance(a)-distance(b)||a.x-b.x||a.z-b.z;
  while(frontier.size) {
    let next=null;for(const p of frontier.values())if(!next||compare(p,next)<0)next=p;
    at=next;order.push(at);solid.add(cellKey(at));pending.delete(cellKey(at));frontier.delete(cellKey(at));
    for(const q of neighbors(at)) {const p=pending.get(cellKey(q));if(p&&air(p))frontier.set(cellKey(p),p);}
  }
  const tail=[...pending.values()];
  return {complete,order,alreadyCorrect:correct,unsupported:complete&&!conflicts.length?tail:[],
    unknown:complete?[]:tail,conflicts,orderKind:'geometric-support',reachability:'unavailable'};
}
export function validateSupport(cells,survey,source) {
  const out=simulateOrder(cells,survey,source);
  return {complete:out.complete,floating:out.unsupported,unknown:out.unknown,conflicts:out.conflicts};
}
export function preflightBuild(params,snapshots={}) {
  const cells=expandBuild(params,{creative:params.source==null}),{design,survey,claim,stock}=snapshots;
  const simulation=simulateOrder(cells,survey,params.source??undefined),bill=billOfMaterials(cells,survey,stock);
  const designKnown=!!(design&&revision(design.revision)&&buildPosition(design.origin));
  const complete=designKnown&&simulation.complete&&fresh(claim)&&bill.stockKnown;
  const binding={source:params.source==null?null:cell(params.source),cells,design:designKnown?{revision:design.revision,origin:cell(design.origin)}:null,
    surveyRevision:survey?.revision??null,claimRevision:claim?.revision??null,stockRevision:stock?.revision??null};
  const status=!complete?'draft':simulation.conflicts.length?'conflict':simulation.unsupported.length?'unsupported':'supported';
  return {version:1,complete:!!complete,status,executionAuthority:false,orderKind:simulation.orderKind,reachability:'unavailable',binding,
    bill,verification:verifyBuild(cells,survey),order:simulation.order,
    unsupported:simulation.unsupported,unknown:simulation.unknown,conflicts:simulation.conflicts};
}
// Current snapshots are supplied independently of the earlier report by the
// trusted host. A complete report is only a restrictive admission check.
export function checkPreflight(params,report,current,expectedOrigin=params.origin) {
  if(!report||report.complete!==true)return {code:null}; // legacy/draft path
  let actual;
  try {actual=preflightBuild(params,current);}catch{return {code:'preflight_mismatch'};}
  if(!actual.complete||canonical(report)!==canonical(actual)
    ||expectedOrigin&&canonical(expectedOrigin)!==canonical(current.design.origin))return {code:'preflight_mismatch'};
  if(actual.status==='unsupported')return {code:'unsupported_design',cells:actual.unsupported.slice(0,16)};
  if(actual.status==='conflict')return {code:'occupied_design',cells:actual.conflicts.slice(0,16)};
  return {code:null};
}
