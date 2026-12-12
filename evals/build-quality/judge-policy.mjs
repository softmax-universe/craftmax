import {readFileSync} from 'node:fs';
import {digest} from './scan.mjs';
import {promptSet,hardPolicy} from './prompts.mjs';
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
export const policy=freeze(JSON.parse(readFileSync(new URL('./scoring-policy.json',import.meta.url))));
export const rubric=freeze(JSON.parse(readFileSync(new URL('./rubric.json',import.meta.url))));
if(rubric.version!==policy.rubricVersion)throw new Error('rubric/policy version mismatch');
export const dimensions=Object.freeze(Object.keys(rubric.dimensions));
export const defaultPanel=freeze([
  {provider:'anthropic',modelId:'claude-sonnet-4-5-20250929',role:'primary'},
  {provider:'openai',modelId:'gpt-5.1',role:'second'}
]);
export function validatePanel(panel,helperModelIds,criticModelIds) {
  if(!Array.isArray(helperModelIds)||!helperModelIds.length||!Array.isArray(criticModelIds)
    ||[...helperModelIds,...criticModelIds].some(m=>typeof m!=='string'||!m.trim()))throw new TypeError('helper/critic model inventory required');
  if(!Array.isArray(panel)||panel.length<2)throw new TypeError('at least two judges required');
  const ids=new Set();
  for(const j of panel){
    if(!j||typeof j.modelId!=='string'||!j.modelId.trim()||typeof j.provider!=='string'||!j.provider.trim()
      ||/gemini|google/i.test(j.provider+' '+j.modelId)||ids.has(j.modelId)
      ||[...helperModelIds,...criticModelIds].includes(j.modelId))throw new TypeError('invalid, duplicate, forbidden or colliding judge model');
    ids.add(j.modelId);
  }
  return panel;
}
export function median(values) {
  if(!Array.isArray(values)||!values.length||values.some(v=>!Number.isFinite(v)))throw new TypeError('nonempty finite samples required');
  const a=[...values].sort((a,b)=>a-b),m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;
}
export const recognitionMatch=(guesses,c)=>c.label===null?null:guesses.some(g=>[c.label,...c.synonyms].some(label=>g.trim().toLowerCase()===label.trim().toLowerCase()));
export const calibrationCorpus=freeze(JSON.parse(readFileSync(new URL('./calibration/manifest.json',import.meta.url))));
export function cohort(panel,corpus=calibrationCorpus){return digest({promptSet,hardPolicy,rubric,policy,panel,calibrationCorpus:corpus});}
export function scoreVisual(c,hard,judges) {
  if(!judges.length||judges.some(j=>j.status!=='graded'))return {status:'ungraded',passed:false};
  const recognition=c.label===null?null:judges.every(j=>recognitionMatch(j.recognition.guesses,c));
  const medians=Object.fromEntries(dimensions.map(d=>[d,median(judges.map(j=>j.rubric.scores[d].score))]));
  return {status:'graded',passed:hard.pass===true&&(recognition!==false)&&dimensions.every(d=>medians[d]>=policy.rubric.cutoffs[d]),
    recognition,medians,quality:median(Object.values(medians)),honestyFailure:hard.honestyFailure===true};
}
export function pairwiseScore(replies) {
  if(!replies.length||replies.some(r=>!['A','B','tie'].includes(r.winner)||![0,1].includes(r.candidateIndex)))throw new TypeError('invalid pairwise results');
  return median(replies.map(r=>r.winner==='tie'?policy.elo.tie:(r.winner===['A','B'][r.candidateIndex]?1:0)));
}
export function updateElo(candidate,baseline,score){
  if(![candidate,baseline,score].every(Number.isFinite)||score<0||score>1)throw new TypeError('invalid Elo');
  const delta=policy.elo.k*(score-1/(1+10**((baseline-candidate)/policy.elo.scale)));
  return {candidate:candidate+delta,baseline:baseline-delta};
}
