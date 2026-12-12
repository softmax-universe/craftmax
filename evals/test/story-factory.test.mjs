import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {storyFactory,storyFixtures} from '../stories/factory.mjs';
import {loadCatalog} from '../stories/catalog.mjs';

test('exhaustive shared registry resolves every executable catalog fixture',async()=>{
 const catalog=await loadCatalog(new URL('../../',import.meta.url));
 const expected={
  'paper-product-basement-mesh':['../stories/product-gol01.mjs','productGol01Session'],
  'paper-product-positive':['../stories/product-min01.mjs','productMin01Session'],
  'paper-product-redteam':['../stories/product-min03.mjs','productMin03Session'],
  'paper-away':['../stories/away.mjs','awaySession'],
  'paper-connection':['../stories/paper.mjs','paperSession'],
  'paper-claims':['../stories/paper.mjs','paperSession'],
  'paper-menu':['../stories/menu.mjs','menuSession'],
  'paper-villager':['../stories/villager.mjs','villagerSession'],
  'paper-product-guard':['../stories/product-guard.mjs','productGuardSession'],
  'paper-product-progress':['../stories/product-progress.mjs','productProgressSession'],
  'paper-product-job':['../stories/product-job.mjs','productJobSession'],
  'paper-product-instruction':['../stories/product-instruction.mjs','productInstructionSession'],
  'paper-product-follow':['../stories/product-follow.mjs','productFollowSession'],
  'paper-product-roof':['../stories/product-roof.mjs','productRoofSession'],
  'paper-product-policy':['../stories/product-policy.mjs','productPolicySession'],
  'paper-product-team':['../stories/product-team.mjs','productTeamSession'],
  'paper-product-drop':['../stories/product-drop.mjs','productDropSession'],
  'paper-product-transfer':['../stories/product-transfer.mjs','productTransferSession'],
  'paper-product-observations':['../stories/product-observations.mjs','productObservationsSession']
 };
 assert.deepEqual([...storyFixtures].sort(),Object.keys(expected).sort());
 for(const [fixture,[module,name]] of Object.entries(expected))assert.equal(await storyFactory(fixture),(await import(module))[name],fixture);
 for(const entry of catalog.filter(s=>!Object.hasOwn(s,'manual')))assert(storyFixtures.includes(entry.fixture),entry.id);
 await assert.rejects(storyFactory('paper-product-typo'),/unsupported story fixture/);
});

test('CLI and gate resolve fixtures through the shared registry without legacy fallback',async()=>{
 for(const file of ['../stories/run.mjs','../gate/measure.mjs']){
  const source=await readFile(new URL(file,import.meta.url),'utf8');
  assert.match(source,/storyFactory\(s(?:tory)?\.fixture\)/);
  assert.doesNotMatch(source,/\.paperSession|\.menuSession|\.villagerSession/);
 }
});
