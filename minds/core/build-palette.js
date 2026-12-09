// Reference full-cube construction palette; data also ships in the Paper adapter.
// RGB is a deterministic texture average, not a biome/lighting colour guarantee.
import data from './build-palette.json' with {type: 'json'};
export const BUILD_PALETTE = Object.freeze(Object.fromEntries(
  Object.entries(data.blocks).map(([block, rgb]) => [block, Object.freeze([...rgb])])));
export const BUILD_BLOCKS = Object.freeze(Object.keys(BUILD_PALETTE));
export const buildBlock = block => typeof block === 'string' && Object.hasOwn(BUILD_PALETTE, block);
