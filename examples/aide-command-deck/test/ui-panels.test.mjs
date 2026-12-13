import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sidecarHTML,nativeSidecarHTML} from '../ui.mjs';
import {fixture,harness,wait} from './ui-harness.mjs';

const panels = ['memory','build','work','factory','slow','bus'];
const plan = (revision,status) => ({body:'h_a',job_id:'job-' + revision,revision,
  job_status:status,total:1,done:status === 'running' ? 0 : 1,parts:[],materials:[],
  voxels:[{x:0,y:64,z:0,block:'minecraft:stone',state:status === 'running' ? 'planned' : 'confirmed'}]});
function assertPanel(h,id,open) {
  assert.equal(h.$(id + '-body').hidden,!open,id + ' visibility');
  assert.equal(h.$(id + '-toggle').getAttribute('aria-expanded'),String(open),id + ' aria-expanded');
}

for (const [name,page] of [['legacy',sidecarHTML],['native',nativeSidecarHTML]]) {
  test(name + ' Build Plan user choice survives active/idle SSE transitions and full document reloads',async () => {
    // Include obsolete per-job preferences: only the panel preference should matter.
    const storage = new Map([['flightdeck.build-job',JSON.stringify({job:'old',open:true})]]);
    let h = harness({page,storage});
    await wait();
    assertPanel(h,'build',false);
    let revision = 0;
    for (const open of [true,false]) {
      await h.$('build-toggle').fire('click');
      assert.equal(storage.get('flightdeck.build'),String(open));
      for (const status of ['running','completed','running','cancelled','running','completed']) {
        const current = plan(++revision,status), {voxels,...summary} = current;
        h.event('voxel.delta',{...summary,reset:true,base_revision:0,upserts:voxels});
        h.event('state.update',{tasks:status === 'running' ? [{id:'task',status:'running'}] : []});
        h.tick(); await wait();
        assertPanel(h,'build',open);
        // Fresh DOM and script context, retaining only browser localStorage.
        h = harness({page,storage,boot:{...fixture(),build_plan:current}});
        await wait();
        assertPanel(h,'build',open);
        h.raw('snapshot',{...fixture(),build_plan:plan(++revision,status === 'running' ? 'completed' : 'running')});
        await wait();
        assertPanel(h,'build',open);
      }
    }
  });

  test(name + ' every rack panel independently persists both open and closed choices on reload',async () => {
    const storage = new Map();
    let h = harness({page,storage});
    for (const open of [true,false]) {
      for (const id of panels) {
        if (h.$(id + '-body').hidden !== open) await h.$(id + '-toggle').fire('click');
        await h.$(id + '-toggle').fire('click');
        assertPanel(h,id,open);
        assert.equal(storage.get('flightdeck.' + id),String(open));
      }
      h = harness({page,storage}); await wait();
      for (const id of panels) assertPanel(h,id,open);
    }
  });
}
