import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseStory} from './catalog.mjs';
import {storyFactory} from './factory.mjs';
import {storyBinding} from '../replay/story-census.mjs';
import {storyDeadline} from '../replies/story-map.mjs';
import {productTeamExpectations,productTeamViews} from './product-team-contract.mjs';
for(const id of ['US-MIN-02','US-MIN-04','US-GOL-02'])test(`strict product factory/deadline/replay inventory ${id}`,async()=>{
 const source=readFileSync(new URL(`../../stories/${id}.yaml`,import.meta.url),'utf8'),s=parseStory(source);
 assert.equal(storyDeadline(id,source),s.timeoutMs+60000);
 assert.throws(()=>storyDeadline('US-MIN-01',source),/mismatch|unsupported/);
 assert.throws(()=>storyDeadline(id,`id: ${id}\nmanual: explicit deferral\n`),/manual/);
 assert.throws(()=>storyDeadline('../secret',source));
 const factory=await storyFactory(s.fixture),session=factory(s);
 assert.equal(typeof session.collect,'function','factory must be synchronous for executeStory cleanup custody');
 assert.equal(typeof session.close,'function');await session.close();
 assert.equal(storyBinding(s).mode,'unsupported','no replay capture fabricated');
});
// Synthetic oracle mutations only, never a physical/timing measurement.
const trial=(team=false,restock=false)=>({team,restock,wallMs:team?1:2,placements:66,conserved:66,rejections:0,private:true,worldExact:true,placementsByRole:{fly:team?33:66,walk:team?33:0}});
const sample=()=>({dataClass:'minor',pairs:Array.from({length:3},()=>({solo:trial(),team:trial(true)})),restock:trial(true,true)});
test('team oracle demands full design, distinct role placements, three actual wins, restock and custody',()=>{
 assert.deepEqual(productTeamViews(sample()),productTeamExpectations('US-GOL-02'));
 for(const mutate of [r=>r.pairs.pop(),r=>r.pairs[0].team.wallMs=3,r=>r.pairs[0].team.placementsByRole={fly:66,walk:0},r=>r.restock.restock=false,r=>r.restock.placements=65,r=>r.restock.conserved=65,r=>r.restock.private=false,r=>r.restock.worldExact=false,r=>r.restock.rejections=1]){
  const r=sample();mutate(r);assert.throws(()=>productTeamViews(r));
 }
});
