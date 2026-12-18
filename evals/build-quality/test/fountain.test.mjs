// Offline reference-plan and prompt regressions; not live Pip/Paper acceptance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stoneFountain } from '../catalog/small.mjs';
import { getEntry, referenceCapture, checkCatalogCapture } from '../catalog/index.mjs';

const key = (x,y,z) => `${x},${y},${z}`;
const water = 'minecraft:water';
function assertBasin(cells) {
  const map = new Map(cells.map(c => [key(c.x,c.y,c.z), c.block]));
  const at = (x,y,z) => map.get(key(x,y,z));
  for (let x=0;x<=6;x++) for(let z=0;z<=6;z++) {
    const d = Math.hypot(x-3,z-3);
    if (d<=3.5) assert.equal(at(x,1,z),'minecraft:stone_bricks','continuous stone floor');
    if (d>2.5 && d<=3.5) assert.equal(at(x,2,z),'minecraft:stone_bricks','raised closed rim');
    if (d<=2.5 && (x!==3 || z!==3)) {
      assert.equal(at(x,2,z),water,'filled basin around pedestal');
      for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]])
        assert.ok(at(x+dx,2,z+dz),'no horizontal leak');
    }
  }
  assert.equal(at(3,2,3),'minecraft:chiseled_stone_bricks');
  assert.equal(at(3,3,3),'minecraft:chiseled_stone_bricks');
  assert.equal(at(3,6,3),water,'central spout');
  const pending = [[3,6,3]], seen = new Set();
  while(pending.length) {
    const [x,y,z] = pending.pop(), k=key(x,y,z);
    if(seen.has(k) || at(x,y,z)!==water) continue;
    seen.add(k);
    for(const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]])
      pending.push([x+dx,y+dy,z+dz]);
  }
  assert.equal(seen.size,cells.filter(c=>c.block===water).length,'spout reaches all basin water');
}

test('stone-fountain reference plan contains sealed floor, raised rim, pedestal and connected water',()=>{
  assertBasin(stoneFountain());
  const entry=getEntry('stone-fountain');
  assert.equal(checkCatalogCapture(referenceCapture(entry),entry).pass,true);
});

test('fountain regression rejects missing floor, rim, basin fill and disconnected spout',()=>{
  const cells=stoneFountain();
  for(const remove of [
    c=>c.x===2&&c.y===1&&c.z===3,
    c=>c.x===0&&c.y===2&&c.z===3,
    c=>c.block===water&&c.y===2,
    c=>c.x===4&&c.y===3&&c.z===3,
  ]) assert.throws(()=>assertBasin(cells.filter(c=>!remove(c))));
});

test('architecture fountain guidance requires sealed floor, gaze, source water and receipts',()=>{
  const source=readFileSync(new URL('../../../coglets/minecraft-product/src/architecture.rs', import.meta.url),'utf8');
  // Match the closing macro line, not punctuation such as ");" inside guidance.
  const guidance=source.split('pub const GUIDANCE: &str = concat!(')[1].split(/^\);\s*$/m)[0]
    .split('\n').map(line=>line.trim()).filter(line=>line.startsWith('"'))
    .map(line=>JSON.parse(line.replace(/,$/,''))).join('');
  for (const pattern of [/exact authenticated owner gaze target/,/solid sealed stone basin floor/,
    /closed stone rim/,/central stone pedestal and spout/,/water source blocks/,
    /water last/,/interrupted or refused water placement is not done/]) assert.match(guidance,pattern);
});
