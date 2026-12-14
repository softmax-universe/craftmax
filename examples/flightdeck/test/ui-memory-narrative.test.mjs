import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,fixture,walk} from './ui-harness.mjs';
import {sidecarHTML,nativeSidecarHTML} from '../ui.mjs';
import {memoryNarration} from '../ui-memory.mjs';

// Model rendered text, rather than textContent (which includes closed details).
const visibleText = node => node.hidden ? '' : node.tagName === 'DETAILS' && !node.open ?
  visibleText(node.firstChild) : node._text + node.children.map(visibleText).join('');
const entries = pane => pane.children.filter(n => n.dataset.memoryEntry === 'true');
const boot = () => ({...fixture(),memory:{
  'memory/timeline':{owner:{entries:[{id:17,at:1797210574318,category:'gaze',icon:'👁️',text:'You looked at oak planks around (-1, 77, 3)'}]}},
  'memory/updates':[
    {id:171,at:1797210514318,coglet:'memory/world',kind:'changed',summary:'Updated 5-room house build',diff:'id: raw-record · at: 1797210514318 · coglet: memory/world · materials: stone → oak'},
    {id:172,at:1797210574318,coglet:'memory/timeline',kind:'added',summary:'1 new observation',diff:'👁️ You looked at oak planks around (-1, 77, 3)'}
  ],
  world:{available:true,landmarks:[{name:'Garden',fact:'Flowers by the river',at:{x:1,y:77,z:3}}],builds:[{id:'house',name:'5-room house',complete:true}]},
  skills:{known:[{id:'place',op:'mc.place',description:'Place carried stock'}]},
  profile:{available:true,preferences:[{name:'Palette',value:'Oak'}],rules:['Ask before demolition']}
}});

for (const page of [sidecarHTML,nativeSidecarHTML]) test('Memory narrates dense rows, keeps technical payload collapsed and removes all Memory copies',async () => {
  const snapshot = boot(), before = structuredClone(snapshot.memory), h = harness({page,boot:snapshot});
  await h.$('memory-toggle').fire('click');
  await h.$('memory-tab-updates').fire('click');
  const pane = h.$('memory-updates'), [newest,older] = entries(pane);
  assert.equal(newest.tagName,'DETAILS'); assert.equal(newest.open,false);
  assert.match(visibleText(newest),/You looked at oak planks around \(-1, 77, 3\)/);
  assert.doesNotMatch(visibleText(pane),/172|1797210574318|memory\/timeline|1 new observation|coglet|kind|summary|diff|title/);
  assert.match(visibleText(older),/Updated 5-room house build/);
  assert.doesNotMatch(visibleText(older),/raw-record|1797210514318|materials:|coglet:|memory\/world/);
  assert.match(walk(newest.firstChild).find(n => n.tagName === 'TIME').textContent,/\d+:\d{2}/);
  newest.open = true;
  assert.match(visibleText(newest),/id172at1797210574318cogletmemory\/timelinekindadded/);
  newest.firstChild.focus();
  h.raw('memory.update',{...snapshot.memory,'memory/updates':[...snapshot.memory['memory/updates'],{id:173,summary:'Rule added: Ask first',coglet:'memory/profile',kind:'added'}]});
  assert.equal(entries(pane).find(n => n.dataset.key.endsWith(':172')).open,true,'disclosure retained by identity');
  assert.equal(entries(pane)[0].open,false,'new records are collapsed');
  for (const section of ['timeline','world','skills','profile','updates']) {
    await h.$('memory-tab-' + section).fire('click');
    assert.ok(entries(h.$('memory-' + section)).every(n => n.className.includes('memory-entry')),section);
    assert.equal(walk(h.$('memory-' + section)).some(n => n.className === 'fd-copy'),false,section);
  }
  assert.equal(h.$('memory-copy'),undefined); assert.equal(h.$('memory-section-copy'),undefined);
  assert.doesNotMatch(page,/Copy Memory JSON|Copy selected section/);
  assert.deepEqual(snapshot.memory,before,'view does not mutate the source');
  assert.match(page,/-webkit-line-clamp:2/);
  assert.match(page,/#shared-memory \.memory-entry > summary[^}]*padding:3px 6px/);
});

test('Memory narration handles missing and invalid times, spatial locations, profile values and escaped prose',() => {
  assert.equal(memoryNarration({at:{x:1,y:77,z:3},name:'Garden',fact:'Flowers'},'world','').time,'');
  assert.equal(memoryNarration({at:'invalid',text:'A memory'},'timeline','').time,'');
  assert.equal(memoryNarration({name:'Palette',value:'Oak'},'profile','Palette').narrative,'Palette · Oak');
  const h = harness({boot:{...fixture(),memory:{'memory/updates':[{id:1,coglet:'memory/timeline',kind:'added',summary:'1 new observation',diff:'<img src=x onerror=alert(1)> remembered'}]}}});
  assert.match(visibleText(entries(h.$('memory-updates'))[0]),/<img src=x/);
  assert.equal(walk(h.$('memory-updates')).some(n => n.tagName === 'IMG'),false);
});
