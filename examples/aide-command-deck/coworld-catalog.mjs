// CB-1 declarative drafts, CB-2 palette and CB-3 controller policy metadata.
// Indexed data is advisory: it never approves a revision or dispatches a build.
import { readFileSync } from 'node:fs';
import { compileDesign } from '../../minds/design/index.js';
import { BUILD_BLOCKS } from '../../minds/core/build-palette.js';
import { blueprintSkill, paletteSkill, policySkill, loadCogentSkills } from './coworld-memory.mjs';

export function craftmaxMemoryCatalog(ops) {
  const blueprints = ['cow', 'castle-tower', 'tree'].map(name => blueprintSkill(name,
    compileDesign(JSON.parse(readFileSync(new URL(`../../evals/creative-design/fixtures/${name}.json`, import.meta.url), 'utf8')))));
  return [...loadCogentSkills(), ...blueprints, paletteSkill('build-palette', BUILD_BLOCKS),
    policySkill('creative-build', { phrases: ['approved declarative voxel build controller'],
      requires: ['mc.place', 'mc.dig'], source: readFileSync(new URL('../../minds/core/build.js', import.meta.url)) }),
    ...Array.from(ops, op => policySkill(op.slice(3), { requires: [op], source: op }))];
}
