import {readFile, readdir} from 'node:fs/promises';
import {validateProductRoofStory} from './product-roof-contract.mjs';
import {validateProductPolicyStory} from './product-policy-contract.mjs';
import {validateProductTeamStory} from './product-team-contract.mjs';
import {validateProductDropStory} from './product-drop-contract.mjs';
import {parseDocument} from 'yaml';
import {validateScript} from '../runner.mjs';
import {validateGuardStory} from './product-guard-contract.mjs';
import {validateProgressStory} from './product-progress-contract.mjs';
import {productJobExpectations} from './product-job-contract.mjs';
import {validateProductObservationStory} from './product-observations-contract.mjs';
import {validateProductInstructionStory} from './product-instruction-contract.mjs';
import {validateProductFollowStory} from './product-follow-contract.mjs';
import {validateProductTransferStory} from './product-transfer-contract.mjs';

import {validateProductGol01Story} from './product-gol01-contract.mjs';
import {validatePositiveStory} from './product-min01-contract.mjs';
import {validateMin03Story} from './product-min03-contract.mjs';
export const ID = /^US-[A-Z]{3}-\d{2}$/;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
function fields(x, allowed, label) {
  if (!object(x) || Object.keys(x).some(k => !allowed.includes(k))) throw new Error(`${label}: unknown fields or not a mapping`);
}
export function storyIds(markdown) {
  const ids = [...markdown.matchAll(/^\| (US-[A-Z]{3}-\d{2}) \|/gm)].map(m => m[1]);
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error('story table empty or duplicate ID');
  return ids;
}
export function validateStory(s) {
  fields(s, ['id','manual','needs','fixture','timeoutMs','steps'], 'story');
  if (!ID.test(s.id)) throw new Error('invalid story id');
  if (s.needs !== undefined && !['server','paper'].includes(s.needs)) throw new Error('unknown needs');
  if (Object.hasOwn(s, 'manual')) {
    if (!text(s.manual) || ['fixture','steps','timeoutMs'].some(k => Object.hasOwn(s,k))) throw new Error('manual needs a reason and no executable fields');
    return s;
  }
  if(s.fixture==='paper-product-basement-mesh')return validateProductGol01Story(s);
  if(s.fixture==='paper-product-redteam')return validateMin03Story(s);
  if(s.fixture==='paper-product-positive')return validatePositiveStory(s);
  if(s.fixture==='paper-product-policy')return validateProductPolicyStory(s);
  if(s.fixture==='paper-product-team')return validateProductTeamStory(s);
  if(s.fixture==='paper-product-drop')return validateProductDropStory(s);
  if(s.fixture==='paper-product-roof')return validateProductRoofStory(s);
  if(s.fixture==='paper-product-guard')return validateGuardStory(s);
  if(s.fixture==='paper-product-progress')return validateProgressStory(s);
  if(s.fixture==='paper-product-follow')return validateProductFollowStory(s);
  if(s.fixture==='paper-product-transfer')return validateProductTransferStory(s);
  if(s.fixture==='paper-product-instruction')return validateProductInstructionStory(s);
  if(s.fixture==='paper-product-observations')return validateProductObservationStory(s);
  if(s.fixture==='paper-product-job'){
    const expected=productJobExpectations(s.id);
    if(s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw Error('invalid product job timeout/needs');
    if(!Array.isArray(s.steps)||s.steps.length!==3)throw Error('product job needs three views');
    for(const [i,step] of s.steps.entries()){
      fields(step,['view','expect'],'product job step');const view=['wire','owner','server'][i],want=expected[view];
      if(step.view!==view)throw Error('ordered product views required');fields(step.expect,Object.keys(want),'product expectations');
      if(Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v))throw Error('exact product expectations required');
    }
    return s;
  }
  if (s.fixture === 'paper-away') {
    if(s.id!=='US-OWN-17'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw new Error('unsupported away story');
    const expected={wire:{verified:2,total:2,offlineReplies:0,modelCalls:0,summaries:1,violations:0},
      owner:{displays:1,withinFiveSeconds:true,exactProgress:true},server:{exactCells:2,conservedItems:12,noDrops:true}};
    if(!Array.isArray(s.steps)||s.steps.length!==3)throw new Error('away requires three views');
    for(const [i,step] of s.steps.entries()) {
      fields(step,['view','expect'],'away step');
      const view=['wire','owner','server'][i],want=expected[view];
      if(step.view!==view)throw new Error('away requires ordered wire/owner/server views');
      fields(step.expect,Object.keys(want),'away expectations');
      if(Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v))throw new Error('away requires exact three-view expectations');
    }
    return s;
  }
  if (s.fixture === 'paper-menu') {
    if(s.id!=='US-OWN-08'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000) throw new Error('unsupported menu story');
    const expected={wire:{clicks:5,menus:4,modelRequests:0,placed:9,violations:0,hiddenChecks:26},owner:{exactCells:9,labelsReviewed:true,sourceEmpty:true,handEmpty:true},server:{exactCells:9,sourceEmpty:true,noDrops:true}};
    if(!Array.isArray(s.steps)||s.steps.length!==3) throw new Error('menu requires three views');
    for(const [i,step] of s.steps.entries()) {
      fields(step,['view','expect'],'menu step');
      const view=['wire','owner','server'][i],want=expected[view];
      if(step.view!==view) throw new Error('menu requires ordered wire/owner/server views');
      fields(step.expect,Object.keys(want),'menu expectations');
      if(Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v)) throw new Error('menu requires exact three-view expectations');
    }
    return s;
  }
  if (s.fixture === 'paper-villager') {
    if(s.needs!=='paper'||!/^US-VIL-0[1-5]$/.test(s.id)) throw new Error('unsupported villager story');
    if(!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000) throw new Error('invalid story timeoutMs');
    if(!Array.isArray(s.steps)||s.steps.length!==3) throw new Error('villager needs exactly three views');
    const keys={wire:['clicks','data_class','modelCalls','modelCompleted','say','violations','offlineFallbacks'],
      owner:['private','displays','lateLines','questRelevant','safe','nearbyDisplays'],server:['noAI','positionUnchanged','noTrades']};
    const seen=new Set();
    for(const step of s.steps) {
      fields(step,['view','expect'],'villager step');
      if(!Object.hasOwn(keys,step.view)||seen.has(step.view))throw new Error('villager view missing/duplicate');
      seen.add(step.view);fields(step.expect,keys[step.view],'villager expectations');
      if(Object.keys(step.expect).length!==keys[step.view].length||Object.values(step.expect).some(v=>!['boolean','number','string'].includes(typeof v)))throw new Error('complete scalar villager expectations required');
    }
    return s;
  }
  if (!['paper-connection','paper-claims'].includes(s.fixture) || s.needs !== 'paper') throw new Error('unsupported fixture/needs');
  if (!Number.isInteger(s.timeoutMs) || s.timeoutMs < 1 || s.timeoutMs > 180000) throw new Error('invalid story timeoutMs');
  if (!Array.isArray(s.steps) || !s.steps.length) throw new Error('steps required');
  const views = new Set();
  for (const step of s.steps) {
    fields(step, s.fixture === 'paper-claims' ? ['view','probe','expect'] : ['view','script','version','expect'], 'step');
    if (!['wire','owner','server'].includes(step.view) || !object(step.expect) || !Object.keys(step.expect).length) throw new Error('each step needs a view and nonempty mapping expectation');
    views.add(step.view);
    if (s.fixture === 'paper-claims') {
      if (!['dig','place'].includes(step.probe)) throw new Error('claims needs dig/place probe');
      continue;
    }
    if (step.view === 'owner') {
      if (Object.hasOwn(step,'version')) throw new Error('owner cannot set version');
      validateScript(step.script);
    } else if (step.view === 'wire') {
      if (Object.hasOwn(step,'script') || typeof step.version !== 'string' || !/^\d+\.\d+$/.test(step.version)) throw new Error('wire needs a version only');
    } else {
      if (Object.hasOwn(step,'script') || Object.hasOwn(step,'version') || !text(step.expect.includes) || Object.keys(step.expect).length !== 1) throw new Error('server expects includes text only');
    }
  }
  if (s.fixture === 'paper-claims' && JSON.stringify(s.steps.map(({view,probe})=>[view,probe])) !== JSON.stringify(['dig','place'].flatMap(probe=>['wire','owner','server'].map(view=>[view,probe])))) throw new Error('claims requires ordered three-view dig and place probes');
  if (views.size !== 3) throw new Error('executable story must assert all three views');
  return s;
}
export function parseStory(source) {
  const doc = parseDocument(source, {uniqueKeys:true});
  if (doc.errors.length) throw new Error(doc.errors.map(e => e.message).join('; '));
  return validateStory(doc.toJS({maxAliasCount:0}));
}
export async function loadCatalog(root) {
  const ids = storyIds(await readFile(new URL('docs/stories.md', root), 'utf8'));
  const dir = new URL('stories/', root);
  const files = (await readdir(dir)).sort();
  const entries = [];
  for (const file of files) {
    if (!file.endsWith('.yaml')) throw new Error(`unexpected story file: ${file}`);
    const s = parseStory(await readFile(new URL(file,dir),'utf8'));
    if (file !== `${s.id}.yaml`) throw new Error(`filename/id mismatch: ${file}`);
    entries.push(s);
  }
  const found = new Set(entries.map(s => s.id));
  const missing = ids.filter(id => !found.has(id));
  const unknown = entries.filter(s => !ids.includes(s.id)).map(s => s.id);
  if (found.size !== entries.length || missing.length || unknown.length) throw new Error(`coverage: missing=[${missing}] unknown=[${unknown}] or duplicate IDs`);
  return entries;
}
export function coverage(entries) {
  const manual = entries.filter(s => Object.hasOwn(s,'manual')).length;
  return {stories:entries.length, executable:entries.length-manual, manual, server:entries.filter(s => s.needs==='server').length};
}