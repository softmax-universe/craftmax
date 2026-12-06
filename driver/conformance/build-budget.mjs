// Build-controller roof200 engineering regression gate, not a launch work-rate gate.
// Same notched 200-cell Paper scene as #51's 71894.824 ms / 837-action baseline.
import assert from 'node:assert/strict';
export const BUILD_ROOF_BUDGET=Object.freeze({blocks:200,maxWallMs:90000,minBlocksPerMin:130});
export function assertBuildRoofBudget({placed,placements,results,wallMs}) {
 const b=BUILD_ROOF_BUDGET;
 assert.equal(placed,b.blocks,'roof placed count');
 assert.equal(placements.length,b.blocks,'roof placement action count');
 assert.equal(new Set(placements.map(p=>`${p.x},${p.y},${p.z}`)).size,b.blocks,'duplicate roof placement');
 assert.equal(results.filter(r=>r.status!=='done').length,0,'roof rejected/failed action');
 assert.ok(Number.isFinite(wallMs)&&wallMs>0,'finite positive roof wall time');
 assert.ok(wallMs<=b.maxWallMs,`roof wall_ms=${wallMs} exceeds ${b.maxWallMs}`);
 const blocksPerMin=b.blocks*60000/wallMs;
 assert.ok(blocksPerMin>=b.minBlocksPerMin,`roof blocks_per_min=${blocksPerMin} below ${b.minBlocksPerMin}`);
 return blocksPerMin;
}
