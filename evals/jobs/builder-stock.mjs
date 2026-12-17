// Distractor palette for material-selection exams, inspired by coworld-minecraft-api.
// Plain blocks only: the saved survival reducer does not place stair blockstates.
export const BUILDER_STOCK=Object.freeze([
  'bricks','oak_planks','cobblestone','dark_oak_planks','white_concrete','stone_bricks','glass'
].map((block,slot)=>Object.freeze({slot,item:`minecraft:${block}`,count:64})));
