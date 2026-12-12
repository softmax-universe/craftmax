import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPlanSummary} from '../architectural-summary.mjs';
import {projectMemory} from '../memory-inspector.mjs';
import {NATIVE_DECISION_SCHEMA} from '../native-product.mjs';
import catalog from '../../../coglets/minecraft-product/catalog.json' with {type:'json'};

test('all architectural skills are exposed in native schema and memory/skills with inspectable schemas and tags', () => {
  const known = projectMemory({skills:catalog.skills}).skills.known;
  for (const id of ['expand_build_brief','compose_site_plan','refine_build_details']) {
    assert(NATIVE_DECISION_SCHEMA.properties.action.anyOf[1].properties.skill.enum.includes(id));
    const entry = known.find(s => s.id === id);
    assert.equal(entry.op,'local.plan');
    assert.equal(entry.category,'architecture');
    assert(entry.tags.includes('build'));
    assert.equal(entry.input_schema.additionalProperties,true); // advisory extras are ignored, never executable
    assert(entry.output_schema.required.includes('kind'));
  }
});
test('brief summary is readable, bounded, advisory and keeps ordinary thoughts unchanged', () => {
  assert.equal(buildPlanSummary({text:'Checking ground'}),'Checking ground');
  const text = buildPlanSummary({build_plan:{kind:'build_brief',style:'Alpine',silhouette:'pitched roof and pillars',palette:['stone','timber','glass','lantern'],dimensions:{width:9,depth:11,height:8},doorway:{width:1,height:2},roof:'pitched',exterior:['porch','planters'],interior:['hearth'],world_palette:['spruce']}});
  for (const s of ['Build Plan','advisory','Alpine','Palette:','Doorway: framed 1 × 2','Anchor pending confirmed ground','Remembered build materials: spruce']) assert(text.includes(s));
  assert(!text.includes('Nearby palette:')); // Historical memory carries no spatial/freshness evidence.
  assert(buildPlanSummary({build_plan:{style:'x'.repeat(10000)}}).length <= 6000);
});
test('site and finishing summaries expose paths, order and depth without claiming completion', () => {
  const site = buildPlanSummary({build_plan:{kind:'site_plan',zones:[{name:'Fountain',bounds:{min:{x:0,z:0},max:{x:4,z:4}}}],paths:{width:3,routing:'between footprints'},order:['site/paths','landmark'],lighting:'every 6 blocks',landscaping:'trees'}});
  assert(site.includes('Fountain: (0, 0) → (4, 4)'));
  assert(site.includes('Paths: 3 blocks wide'));
  assert(site.includes('Order: site/paths → landmark'));
  const pass = buildPlanSummary({build_plan:{kind:'finishing_pass',checklist:['window sills','lanterns'],completion_rule:'Only confirmed receipts count'}});
  assert(pass.includes('Finishing depth pass') && pass.includes('window sills') && pass.includes('Only confirmed receipts count'));
});
