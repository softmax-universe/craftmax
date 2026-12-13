import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,fixture,walk, cogletNode} from './ui-harness.mjs';
import {Sidecar} from '../sidecar.mjs';
import {nativeSidecarHTML} from '../ui.mjs';

const entries = (h,id) => walk(h.$('memory-' + id)).filter(n => n.dataset.memoryEntry === 'true');
const visible = (h,id) => entries(h,id).filter(n => !n.hidden);
function boot() {
  const s = new Sidecar(); s.pinThread('t');
  s.memoryContext = {skills:[{id:'tower',op:'mc.place',description:'Place oak stock'}]};
  s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p'}}],state:{body:'h_a',data:{owner:{player:'p'},
    blackboard:{world:'demo',pinned:[{name:'Oak grove',fact:'North meadow'}],recentBuilds:[]},
    memory:{profile:{preferences:[{name:'Palette',value:'Oak'}],rules:['Ask before demolition']}}}}});
  s.emit('memory.timeline',{body:'h_a',entries:[{at:1,category:'move',text:'Walked to oak grove',icon:'•'}]});
  const value = {...fixture(),...s.snapshot()}; s.close(); return value;
}
for (const page of [undefined,nativeSidecarHTML]) {
  test('every memory graph node opens and focuses compact Memory view in one click',async () => {
    const h = harness({page,boot:boot()}); await h.$('bus-toggle').fire('click');
    for (const [index,id] of ['timeline','world','skills','profile','minecraft'].entries()) {
      const node = cogletNode(h,'memory/' + id);
      assert.ok(node,id);
      await node.fire(index % 2 ? 'keydown' : 'click',{key:'Enter'});
      assert.equal(h.$('memory-body').hidden,false);
      if (id === 'minecraft') {
        assert.equal(h.$('memory-minecraft').open,true);
        assert.equal(h.document.activeElement,h.$('kb-query'));
        continue;
      }
      assert.equal(h.$('memory-' + id).hidden,false);
      assert.equal(h.$('memory-tab-' + id).getAttribute('aria-selected'),'true');
      assert.equal(h.document.activeElement,h.$('memory-search'));
      assert.equal(h.$('memory-search-scope').value,'active');
    }
    for (const id of ['world','skills','profile']) {
      assert.ok(entries(h,id).length,id);
      assert.ok(entries(h,id).every(n => n.tagName === 'DETAILS' && !n.open),id);
    }
    assert.doesNotMatch(h.$('shared-memory').textContent,/\[object Object\]|\{"/);
  });
  test('live search matches collapsed content, scopes, counts, clear, and streamed replacement',async () => {
    const h = harness({page,boot:boot()}); await h.$('memory-toggle').fire('click');
    await h.$('memory-tab-profile').fire('click');
    h.$('memory-search').value = ' OAK '; await h.$('memory-search').fire('input');
    assert.equal(visible(h,'profile').length,1);
    assert.match(h.$('memory-search-count').textContent,/1 of 2 entries/);
    assert.equal(visible(h,'profile')[0].open,false);
    h.$('memory-search-scope').value = 'all'; await h.$('memory-search-scope').fire('change');
    for (const id of ['timeline','world','skills','profile','updates']) assert.equal(h.$('memory-' + id).hidden,false);
    for (const id of ['timeline','world','skills','profile','updates']) assert.ok(visible(h,id).length,id);
    h.$('memory-search').value = 'stock'; await h.$('memory-search').fire('input');
    assert.ok(visible(h,'skills').length);
    assert.equal(visible(h,'profile').length,0);
    h.$('memory-search').value = '<img src=x>'; await h.$('memory-search').fire('input');
    assert.match(h.$('memory-search-count').textContent,/No matches/);
    assert.equal(walk(h.$('shared-memory')).some(n => n.tagName === 'IMG'),false);
    h.raw('snapshot',{...fixture(),memory:{}});
    assert.match(h.$('memory-search-count').textContent,/0 of 0 entries/);
    await h.$('memory-search-clear').fire('click');
    assert.equal(h.$('memory-search').value,''); assert.equal(h.$('memory-search-clear').disabled,true);
    h.raw('snapshot',boot());
    assert.ok(visible(h,'skills').length);
  });
}
