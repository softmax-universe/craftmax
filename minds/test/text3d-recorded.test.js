import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {textTo3D,MODELS} from '../text3d/index.js';
import {renderDesign} from '../design/render.js';
// Replays the real 2026-12-11 Replicate cow generation (evals/creative-text3d/live-smoke.mjs) offline.
const dir=new URL('../../evals/creative-text3d/fixtures/',import.meta.url);
const [glb,recorded,expected]=await Promise.all([readFile(new URL('model.glb',dir)),readFile(new URL('recorded.json',dir),'utf8').then(JSON.parse),readFile(new URL('import.json',dir),'utf8').then(JSON.parse)]);
const policy={data_class:'adult',mode:'blocklist-moderation',reply_chars:{adult:200,minor:200}};
function replay() {
  const subs=recorded.filter(r=>r.op==='submit'),polls=new Map(recorded.filter(r=>r.op==='poll').map(r=>[r.response.id,r.response])),seen=[];
  return {seen,name:'recorded',
    submit:async r=>{const s=subs[seen.length];assert.deepEqual(r,s.request);seen.push(r);return s.response;},
    poll:async id=>polls.get(id),
    download:async(url,o)=>{assert.equal(url,recorded.find(r=>r.op==='download').url);assert.ok(o.maxBytes>=glb.length);return glb;}};
}
test('recorded cow replay: identical requests, GLB, voxels, cost log and render',async()=>{
  const provider=replay();
  const r=await textTo3D({prompt:'a cow standing, simple low-poly animal',policy,provider,size:[20,14,12]});
  assert.equal(provider.seen.length,2);
  assert.equal(r.model,MODELS.primary.model);
  assert.equal(r.glbSha256,createHash('sha256').update(glb).digest('hex'));
  assert.equal(r.glbSha256,expected.glbSha256);
  assert.deepEqual(r.artifact,expected.artifact);
  assert.equal(r.artifact.cells.length,215);
  assert.equal(r.cost.estimatedUsd,0.053);
  assert.deepEqual(r.cost.entries.map(e=>e.stage),['reference-image','mesh','download']);
  const frames=renderDesign(r.artifact);
  assert.equal(frames.length,4);
  for(const f of frames)assert.equal(Buffer.from(f.png).subarray(1,4).toString(),'PNG');
});
