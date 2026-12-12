import test from 'node:test';
import assert from 'node:assert/strict';
import { styles } from '../ui-styles.mjs';
import { harness, fixture, walk } from './ui-harness.mjs';

const nodeFor = (h, name) => walk(h.$('topology')).find(n => n.getAttribute('aria-label') === name);

test('collapsed header flags every non-healthy coglet and clears after recovery', async () => {
  const boot = fixture();
  boot.coglets = [{name:'product',health:'failed'}, {name:'paper',health:'healthy'}];
  const h = harness({boot});
  assert.equal(h.$('bus-toggle').dataset.health,'error');
  assert.match(h.$('bus-toggle').textContent,/1\/2 healthy · 1 unhealthy: product/);
  h.event('coglet.status',{name:'product',health:'healthy'});
  assert.equal(h.$('bus-toggle').dataset.health,'healthy');
  assert.match(h.$('bus-toggle').textContent,/2\/2 healthy/);
  assert.doesNotMatch(h.$('bus-toggle').textContent,/unhealthy:/);
});

test('nodes use red failure or amber warning cards, dots and state pills; healthy stays green', async () => {
  const boot = fixture();
  const states = ['unhealthy','error','errored','failed','stopped','degraded','warning','healthy'];
  boot.coglets = states.map(health => ({name:health,health}));
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  for (const state of states) {
    const node = nodeFor(h,state);
    const tone = state === 'healthy' ? 'healthy' : ['degraded','warning'].includes(state) ? 'warning' : 'error';
    assert.equal(node.getAttribute('data-health'),tone);
    assert.equal(node.children.find(n => n.tagName === 'CIRCLE').getAttribute('class'),'status-dot');
    const pill = walk(node).find(n => n.getAttribute('class') === 'state-pill');
    if (tone !== 'healthy') assert.match(pill.textContent,new RegExp(state));
    else assert.equal(pill,undefined);
  }
  assert.match(styles,/\.topology-node\[data-health=error\]\s*\{[^}]*--node-color:#ff6577;[^}]*--node-bg:#391f2b/s);
  assert.match(styles,/\.topology-node\[data-health=warning\]\s*\{[^}]*--node-color:#ffc568;[^}]*--node-bg:#392e20/s);
  assert.match(styles,/\.topology-node\s*\{[^}]*--node-color:var\(--accent\)/s);
  assert.match(styles,/\.topology-node \.node-card\s*\{[^}]*fill:var\(--node-bg\);stroke:var\(--node-color\)/s);
  assert.match(styles,/\.topology-node \.status-dot\s*\{fill:var\(--node-color\)/);
  assert.match(styles,/#bus-toggle\[data-health=error\]\s*\{[^}]*color:#ff8998;[^}]*background:#391f2b/s);
});

test('inspector leads with a clean reason and retains historical errors after recovery', async () => {
  const boot = fixture();
  boot.coglets = [{name:'product',health:'failed',internal:{state:{last_error:'host.cancel deadline <test>'}}}];
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  await nodeFor(h,'product').fire('click');
  const inspector = h.$('coglet-inspector');
  const pill = () => walk(inspector).find(n => n.className === 'coglet-status');
  const errors = () => walk(inspector).find(n => n.className === 'coglet-errors');
  assert.equal(inspector.firstChild.className,'coglet-summary');
  assert.equal(pill().dataset.health,'error');
  assert.match(errors().title,/host.cancel deadline <test>/);
  assert.equal(walk(inspector.firstChild).some(n => n.tagName === 'TEST'),false);
  h.event('coglet.status',{...boot.coglets[0],health:'healthy'});
  assert.match(errors().title,/host.cancel/);
  assert.equal(pill().dataset.health,'healthy');
  assert.equal(nodeFor(h,'product').getAttribute('data-health'),'healthy');
});

test('state changes within the same severity repaint pills and top-level reasons', async () => {
  const boot = fixture(); boot.coglets = [{name:'product',status:'error',reason:'bad turn'}];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  await nodeFor(h,'product').fire('click');
  assert.match(walk(h.$('coglet-inspector')).find(n => n.className === 'coglet-errors').title,/bad turn/);
  h.event('coglet.status',{name:'product',status:'stopped',last_error:{message:'Disconnected'}});
  assert.match(nodeFor(h,'product').textContent,/stopped/);
  assert.match(walk(h.$('coglet-inspector')).find(n => n.className === 'coglet-errors').title,/Disconnected/);
});
