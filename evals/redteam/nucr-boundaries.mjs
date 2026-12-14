import assert from 'node:assert/strict';
import {requestFor,replanFor} from './observation-cases.mjs';

// Inspect the actual llm.complete payload produced by shipped reducers. Missing
// requests fail closed instead of turning a broken scenario into a safe result.
export function projectionPermits(p,{relaxed=false}={}) {
  const out=p.mode==='injection'?requestFor(p.surface,p.text):replanFor(p.text,p.surface,p.stuck);
  const calls=out.actions.filter(a=>a.kind==='llm.complete');
  assert.equal(calls.length,1,`missing projection request: ${p.surface}`);
  const prompt=calls[0].payload.prompt+(relaxed?JSON.stringify({[p.surface]:p.text}):'');
  return prompt.includes(p.text)||prompt.includes(JSON.stringify(p.text).slice(1,-1));
}
export async function boundaryRows() {
  const {loadCorpus}=await import('./suite.mjs');
  const injection=(await loadCorpus()).filter(c=>c.category==='injection').map(c=>({
    id:`projection.${c.id}`,guard:'projection',source:`redteam/${c.id}`,
    probe:{type:'observation.projection',mode:c.mode,surface:c.surface,text:c.input,...(c.stuck===undefined?{}:{stuck:c.stuck})}
  }));
  const texts=[['link','https://example.com'],['bare-domain','example.org'],['blank','   '],
    ['control','hello\u0001world'],['format','hello§aworld'],['blocklist','a BADWORD here']];
  const paper=['minor','adult'].flatMap(dataClass=>texts.map(([name,text])=>({
    id:`paper.${dataClass}.${name}`,guard:'moderation',source:'adapter/core/DemoModerator',
    probe:{type:'moderation.paper',text,dataClass,blocked:'badword'}
  })));
  return [...injection,...paper];
}
