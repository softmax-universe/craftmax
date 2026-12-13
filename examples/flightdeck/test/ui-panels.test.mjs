import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sidecarHTML,nativeSidecarHTML} from '../ui.mjs';
import {styles} from '../ui-styles.mjs';
import {fixture,harness,wait,walk} from './ui-harness.mjs';

const tabs = ['memory','build','factory','bus','slow'];
const names = ['Memory','Build Plan','Factory','Coglets & Bus','Prompts'];
const plan = (revision,status) => ({body:'h_a',job_id:'job-' + revision,revision,
  job_status:status,total:50,done:33,parts:[],materials:[],voxels:[]});
function assertTab(h,selected) {
  for (const id of tabs) {
    assert.equal(h.$(id + '-body').hidden,id !== selected,id + ' visibility');
    assert.equal(h.$(id + '-toggle').getAttribute('aria-selected'),String(id === selected));
    assert.equal(h.$(id + '-toggle').tabIndex,id === selected ? 0 : -1);
  }
  const header = h.$('current-work');
  assert.equal(header.parent,h.$('instrument-rack'));
  assert.ok(!walk(h.$('rack-content')).includes(header),'header is outside scrolling content');
  for (let node = header; node; node = node.parent) assert.equal(node.hidden,false);
}

for (const [name,page] of [['legacy',sidecarHTML],['native',nativeSidecarHTML]]) {
  test(name + ' pinned header and exclusive tabs persist through SSE, job transitions and reload',async () => {
    const storage = new Map([['flightdeck.build-job',JSON.stringify({job:'old',open:true})]]);
    let h = harness({page,storage}); await wait();
    assertTab(h,'build');
    let revision = 0;
    for (const [i,id] of tabs.entries()) {
      assert.equal(h.$(id + '-toggle').getAttribute('role'),'tab');
      assert.equal(h.$(id + '-toggle').firstChild.textContent,names[i]);
      await h.$(id + '-toggle').fire('click');
      assert.equal(storage.get('flightdeck.right-tab'),JSON.stringify(id));
      for (const status of ['running','completed','cancelled','running']) {
        const current = plan(++revision,status);
        h.raw('snapshot',{...fixture(),build_plan:current}); await wait();
        h.tick(); await wait(); assertTab(h,id);
        h.event('voxel.delta',{...current,revision:++revision,reset:true,base_revision:0,upserts:[]});
        h.event('hud.update',{body:'h_a',text:'Building oak planks…',mood:'working'});
        assertTab(h,id);
        h = harness({page,storage,boot:{...fixture(),build_plan:current}}); await wait();
        assertTab(h,id);
      }
      // Clicking the active tab cannot collapse the pane.
      await h.$(id + '-toggle').fire('click'); assertTab(h,id);
    }
  });

  test(name + ' header projects clean goal, live count, verb and disconnected state',async () => {
    const boot = {...fixture(),goals:[{title:'[internal] Build a cabin <goal>',status:'active'}],
      build_plan:plan(1,'running'),presence:{label:'Building oak planks…'},
      status:{...fixture().status,hud:'Player voice transcript',hud_source:'voice'}};
    const h = harness({page,boot}); await wait();
    assert.equal(h.$('current-goal').textContent,'Build a cabin');
    assert.equal(h.$('current-count').textContent,'33/50');
    assert.equal(h.$('current-progress').value,66);
    assert.equal(h.$('current-verb').textContent,'Building oak planks…');
    for (const id of tabs) { await h.$(id + '-toggle').fire('click'); assertTab(h,id); }
    h.event('native.context',{slow_loop:{active_goal:{title:'Make a cabin (33/50)',status:'active',progress:'33/50'}}});
    h.event('task.update',{goals:[]});
    assert.equal(h.$('current-goal').textContent,'Make a cabin');
    assert.equal(h.$('current-count').textContent,'33/50');
    h.event('native.context',{slow_loop:{active_goal:{title:'Old goal',status:'done'}}});
    assert.equal(h.$('current-goal').textContent,'No active goal');
    h.event('state.update',{status:{connected:false}});
    assert.equal(h.$('current-status').textContent,'Offline');
    assert.equal(h.$('current-count').textContent,'—');
  });

  test(name + ' unhealthy coglet badge updates off-tab and clears on recovery',async () => {
    const h = harness({page}); await h.$('memory-toggle').fire('click');
    h.event('coglet.status',{name:'planner',health:'failed',reason:'crashed'});
    assertTab(h,'memory');
    assert.equal(h.$('bus-toggle').dataset.health,'error');
    assert.equal(h.$('bus-badge').dataset.health,'error');
    assert.equal(h.$('bus-badge').textContent,'1');
    h.event('coglet.status',{name:'planner',health:'healthy'});
    assert.equal(h.$('bus-badge').dataset.health,'healthy');
    assertTab(h,'memory');
  });

  test(name + ' invalid stored tab falls back and keyboard navigation persists',async () => {
    const storage = new Map([['flightdeck.right-tab','"obsolete"']]);
    const h = harness({page,storage}); assertTab(h,'build');
    await h.$('build-toggle').fire('keydown',{key:'End'}); assertTab(h,'slow');
    assert.equal(h.document.activeElement,h.$('slow-toggle'));
    await h.$('slow-toggle').fire('keydown',{key:'ArrowRight'}); assertTab(h,'memory');
    assert.equal(storage.get('flightdeck.right-tab'),'"memory"');
  });
}

test('rack layout pins header and tabs outside the only scrolling panel',() => {
  assert.match(styles,/#instrument-rack\s*\{[^}]*flex-direction:column;overflow:hidden/);
  assert.match(styles,/#current-work\s*\{[^}]*flex:none/);
  assert.match(styles,/#rack-content\s*\{[^}]*min-height:0;overflow:hidden/);
  assert.match(styles,/\.instrument-body\s*\{[^}]*height:100%;overflow:auto/);
  assert.match(styles,/\.rack-badge\[data-health=error\]\s*\{[^}]*color:#ff8998/);
});
