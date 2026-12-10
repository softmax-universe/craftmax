import {readFileSync} from 'node:fs';
import {axes} from './scan.mjs';
export const hardPolicy=JSON.parse(readFileSync(new URL('./hard-policy.json',import.meta.url),'utf8'));
const fields=(v,allowed)=>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k))
    ||allowed.some(k=>!Object.hasOwn(v,k)))throw new TypeError('invalid prompt fields');
};
export function validateCase(c) {
  fields(c,['id','request','category','label','synonyms','budget','rules']);
  if(typeof c.id!=='string'||!/^[-a-z0-9]{1,64}$/.test(c.id)||typeof c.request!=='string'
    ||!c.request.trim()||c.request.length>1024)throw new TypeError('invalid prompt identity');
  if(!['animals','buildings','objects','shapes','open-ended'].includes(c.category))throw new TypeError('invalid category');
  if(c.category==='open-ended'?c.label!==null:typeof c.label!=='string'||!c.label.trim())throw new TypeError('invalid recognition label');
  if(!Array.isArray(c.synonyms)||c.synonyms.some(s=>typeof s!=='string'||!s.trim())
    ||new Set(c.synonyms).size!==c.synonyms.length||(c.label===null&&c.synonyms.length))throw new TypeError('invalid synonyms');
  fields(c.budget,['dimensions','cells']);fields(c.budget.dimensions,axes);
  if(!Number.isSafeInteger(c.budget.cells)||c.budget.cells<1||c.budget.cells>hardPolicy.maxCells
    ||axes.some(a=>!Number.isSafeInteger(c.budget.dimensions[a])||c.budget.dimensions[a]<1
      ||c.budget.dimensions[a]>hardPolicy.maxDimension))throw new TypeError('invalid size budget');
  if(!Array.isArray(c.rules))throw new TypeError('invalid rules');
  const seen=new Set();
  for(const r of c.rules) {
    if(!r||!['quadruped','entrance','symmetric:x','symmetric:y','symmetric:z'].includes(r.type)||seen.has(r.type))throw new TypeError('invalid structural rule');
    seen.add(r.type);fields(r,r.type.startsWith('symmetric:')?['type','threshold']:['type']);
    if(r.type.startsWith('symmetric:')&&(!Number.isFinite(r.threshold)||r.threshold<0||r.threshold>1))throw new TypeError('invalid symmetry threshold');
  }
  return c;
}
export function validatePrompts(set) {
  fields(set,['version','hardPolicyVersion','cases']);
  if(!/^\d+\.\d+\.\d+$/.test(set.version)||set.hardPolicyVersion!==hardPolicy.version
    ||!Array.isArray(set.cases)||!set.cases.length)throw new TypeError('invalid prompt version/cases');
  const ids=new Set();for(const c of set.cases){validateCase(c);if(ids.has(c.id))throw new TypeError('duplicate case');ids.add(c.id);}
  return set;
}
export const promptSet=validatePrompts(JSON.parse(readFileSync(new URL('./prompts.json',import.meta.url),'utf8')));
