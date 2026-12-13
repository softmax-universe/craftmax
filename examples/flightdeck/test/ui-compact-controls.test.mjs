import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,fixture,walk} from './ui-harness.mjs';
import {nativeSidecarHTML,sidecarHTML} from '../ui.mjs';

for (const page of [sidecarHTML,nativeSidecarHTML]) {
  test('bus expansion exposes payload immediately and folds only raw metadata',async () => {
    const copies = [], h = harness({page,clipboard:{writeText:async v => copies.push(JSON.parse(v))}});
    await h.$('bus-toggle').fire('click');
    const data = {publisher:'adapter',correlation_id:'corr-7493',event:{type:'mc.failed',from:'planner',to:'adapter',
      summary:'Could not place block',params:{id:'helper-42',type:'minecraft:stone',kind:'block',reason:'Outside claim',args:{x:1},receipt:{status:'refused'}}}};
    h.event('bus',data,7493);
    await h.$('bus-waterfall').firstChild.firstChild.fire('click');
    const root = h.$('bus-waterfall').firstChild.children[1];
    const fields = root.children.find(n => n.tagName === 'DL');
    assert.match(fields.textContent,/Could not place block/); assert.match(fields.textContent,/Outside claim/);
    assert.match(fields.textContent,/fromplanner.*toadapter/);
    const labels = fields.children.filter(n => n.tagName === 'DT').map(n => n.textContent);
    assert.ok(!labels.some(n => ['time','data','correlation id','publisher','event','params'].includes(n)));
    assert.match(fields.textContent,/idhelper-42.*typeminecraft:stone.*kindblock/);
    const metadata = root.children.find(n => n.className === 'bus-metadata');
    assert.equal(metadata.open,false); assert.equal(metadata.firstChild.textContent,'Raw metadata');
    assert.match(metadata.textContent,/7493/); assert.match(metadata.textContent,/corr-7493/);
    await root.firstChild.fire('click'); assert.equal(copies.at(-1).id,7493); assert.deepEqual(copies.at(-1).data,data);
  });
  test('Memory search defaults closed and preserves query, scope and disclosure across SSE paints',async () => {
    const h = harness({page}); await h.$('memory-toggle').fire('click');
    const toggle = h.$('memory-search-toggle'), bar = h.$('memory-search-bar');
    assert.equal(bar.hidden,true); assert.equal(toggle.getAttribute('aria-expanded'),'false');
    assert.equal(toggle.getAttribute('aria-label'),'Toggle memory search');
    assert.equal(toggle.parent,h.$('memory-tabs').parent);
    await toggle.fire('click');
    assert.equal(bar.hidden,false); assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(h.document.activeElement,h.$('memory-search'));
    h.$('memory-search').value = 'oak'; await h.$('memory-search').fire('input');
    h.$('memory-search-scope').value = 'all'; await h.$('memory-search-scope').fire('change');
    h.raw('snapshot',{...fixture(),memory:{profile:{preferences:['Oak']}}});
    assert.equal(bar.hidden,false); assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(h.$('memory-search').value,'oak'); assert.equal(h.$('memory-search-scope').value,'all');
    assert.equal(h.document.activeElement,h.$('memory-search'));
    await toggle.fire('click');
    h.raw('snapshot',{...fixture(),memory:{profile:{preferences:['Oak','Stone']}}});
    h.event('state.update',{status:{connected:true}});
    assert.equal(bar.hidden,true); assert.equal(toggle.getAttribute('aria-expanded'),'false');
    await toggle.fire('click'); assert.equal(h.$('memory-search').value,'oak');
  });

  test('all Memory and shared inspector copy buttons use decorative SVGs, feedback and exact JSON',async () => {
    const copied = [], boot = {...fixture(),memory:{world:{landmarks:[{name:'Oak'}]}}};
    const h = harness({page,boot,clipboard:{writeText:async v => copied.push(JSON.parse(v))}});
    await h.$('memory-toggle').fire('click');
    const buttons = walk(h.$('memory-body')).filter(n => n.className === 'copy-json');
    assert.ok(buttons.length >= 6);
    for (const button of buttons) {
      assert.equal(button.getAttribute('aria-label'),'Copy JSON'); assert.equal(button.getAttribute('title'),'Copy JSON');
      assert.equal(button.textContent,'');
      assert.equal(button.firstChild.tagName,'SVG'); assert.equal(button.firstChild.getAttribute('aria-hidden'),'true');
      await button.fire('click');
      assert.equal(button.dataset.copyState,'success'); assert.equal(button.textContent,'');
      assert.equal(button.firstChild.firstChild.getAttribute('d'),'m5 12 4 4L19 6');
      h.timeouts.at(-1)(); assert.equal(button.getAttribute('title'),'Copy JSON');
      assert.equal(button.dataset.copyState,'');
    }
    await h.$('memory-copy').fire('click'); assert.deepEqual(copied.at(-1).world,boot.memory.world);
    assert.doesNotMatch(page,/>Copy JSON<\/button>/);
  });
}
