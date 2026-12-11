import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,symlink,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {importMesh,nearestBlock} from '../import/index.js';
import {voxelize} from '../import/voxelize.js';
import {BUILD_PALETTE} from '../core/build-palette.js';
import {renderDesign} from '../design/render.js';
import {toBuildParams,validateArtifact} from '../design/index.js';
const root=fileURLToPath(new URL('../../evals/creative-import/fixtures/',import.meta.url));
const load=(file,size=[6,6,6],hollow=false)=>importMesh({root,file,size,hollow});
const at=(a,x,y,z)=>a.cells.find(c=>c.x===x&&c.y===y&&c.z===z);

test('committed CC0 OBJ stool preserves separated legs and open silhouette, CB-1 conversion',async()=>{
  const a=await load('stool.obj',[6,5,6]);assert.deepEqual(await load('stool.obj',[6,5,6]),a);
  validateArtifact(a.artifact);assert.deepEqual(a.artifact.dimensions,{x:6,y:5,z:6});
  for(const x of [0,5])for(const z of [0,5])assert.ok(at(a.artifact,x,0,z));
  assert.equal(at(a.artifact,3,0,3),undefined);assert.ok(at(a.artifact,3,4,3));
  assert.ok(Object.keys(a.artifact.materials).length>1);
  const p=toBuildParams(a.artifact,{origin:{x:0,y:78,z:0},source:{x:-6,y:78,z:7}});
  assert.equal(p.placements.length,a.artifact.cells.length);assert.equal(p.placements[0].y,78);
});

test('embedded textured GLB: full volume vs hollow shell, exact 4096 cap and determinism',async()=>{
  const full=await load('painted-cube.glb',[16,16,16]);
  const shell=await load('painted-cube.glb',[16,16,16],true);
  assert.equal(full.artifact.cells.length,4096);assert.equal(shell.artifact.cells.length,1352);
  assert.equal(at(shell.artifact,8,8,8),undefined);assert.ok(at(full.artifact,8,8,8));
  assert.ok(Object.keys(full.artifact.materials).length>=2);
  assert.deepEqual(await load('painted-cube.glb',[16,16,16]),full);
  assert.equal(full.report.interiorCells,2744);
  await assert.rejects(load('painted-cube.glb',[17,16,16]),/4096/);
  for(const size of [[0,1,1],[1.5,2,2],[Infinity,1,1],[129,1,1]])await assert.rejects(load('stool.obj',size));
  await assert.rejects(importMesh({root,file:'stool.obj',size:[2,2,2],hollow:'true'}));
});

test('colour oracle: nearest canonical CB-2 RGB, deterministic tie order, full render coverage',async()=>{
  for(const [block,rgb] of Object.entries(BUILD_PALETTE)){
    const got=nearestBlock(rgb),ties=Object.keys(BUILD_PALETTE).filter(b=>JSON.stringify(BUILD_PALETTE[b])===JSON.stringify(rgb)).sort();
    assert.equal(got.block,ties[0]);assert.equal(got.error,0,block);
  }
  assert.throws(()=>nearestBlock([NaN,0,0]));
  for(const f of renderDesign((await load('painted-cube.glb')).artifact))assert.deepEqual(f.unmappedColours,[]);
});

test('four-view PNG and artifact goldens are read-only exact comparisons for both local formats',async()=>{
  for(const [file,size] of [['stool.obj',[6,5,6]],['painted-cube.glb',[6,6,6]]]) {
    const {artifact}=await load(file,size),name=file.split('.')[0];
    assert.deepEqual(artifact,JSON.parse(await readFile(path.join(root,name+'.json'),'utf8')));
    for(const f of renderDesign(artifact))assert.deepEqual(Buffer.from(f.png),await readFile(path.join(root,`${name}-${f.azimuth}.png`)));
  }
});

test('local authority refuses external paths, traversal, symlinked ancestors/files/resources and malformed input',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cb6-'));
  try {
    await mkdir(path.join(dir,'inside'));await writeFile(path.join(dir,'outside.obj'),'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    await symlink('../outside.obj',path.join(dir,'inside','link.obj'));
    await symlink('..',path.join(dir,'inside','escape'));
    const run=file=>importMesh({root:path.join(dir,'inside'),file,size:[2,2,2]});
    for(const name of ['../outside.obj','/etc/passwd','https://host/x.obj','file:/x.obj','a%2fb.obj','a\\b.obj','./x.obj','link.obj','escape/outside.obj'])await assert.rejects(run(name),undefined,name);
    await writeFile(path.join(dir,'inside','bad.obj'),'mtllib https://example.com/material.mtl\n');await assert.rejects(run('bad.obj'));
    await writeFile(path.join(dir,'inside','bad.obj'),'mtllib evil.mtl\n');await symlink('../outside.obj',path.join(dir,'inside','evil.mtl'));await assert.rejects(run('bad.obj'));
    await writeFile(path.join(dir,'inside','bad.glb'),'corrupt');await assert.rejects(run('bad.glb'));
    await writeFile(path.join(dir,'inside','large.obj'),Buffer.alloc(8*1024*1024+1));await assert.rejects(run('large.obj'),/byte cap/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('degenerate geometry and bounded expensive work fail rather than return partial artifacts',()=>{
  const colours=[[255,0,0],[255,0,0],[255,0,0]];
  assert.throws(()=>voxelize([{positions:[[0,0,0],[0,0,0],[0,0,0]],colours}],{size:[2,2,2]}),/degenerate/);
  const t={positions:[[0,0,0],[1,0,1],[0,1,1]],colours};
  assert.throws(()=>voxelize(Array(8192).fill(t),{size:[16,16,16]}),/work cap/);
  assert.throws(()=>voxelize([t],{size:[2,2,2]},{check(){throw Error('deadline');}}),/deadline/);
});
