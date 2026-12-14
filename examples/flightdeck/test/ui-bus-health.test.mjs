import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, fixture, walk, cogletNode, cogletInspector } from './ui-harness.mjs';

const nodeFor = cogletNode;

test('collapsed header flags every non-healthy coglet and clears after recovery', async () => {
  const boot = fixture();
  boot.coglets = [{name:'product',health:'failed'}, {name:'paper',health:'healthy'}];
  const h = harness({boot});
  assert.equal(h.$('bus-toggle').dataset.health,'error');
  assert.match(h.$('bus-toggle').title,/1\/2 healthy · 1 unhealthy: product/);
  h.event('coglet.status',{name:'product',health:'healthy'});
  assert.equal(h.$('bus-toggle').dataset.health,'healthy');
  assert.match(h.$('bus-toggle').title,/2\/2 healthy/);
  assert.doesNotMatch(h.$('bus-toggle').title,/unhealthy:/);
});

test('Coglet nodes report failed and degraded health accessibly, and healthy stays green', async () => {
  const boot = fixture();
  const states = ['unhealthy','error','errored','failed','stopped','degraded','warning','healthy'];
  boot.coglets = states.map(health => ({name:health,health}));
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  for (const state of states) {
    const node = nodeFor(h,state);
    assert.equal(node.getAttribute('data-health'),state === 'healthy' ? 'healthy' : 'error');
    assert.equal(node.getAttribute('aria-label'),state + ': ' + state);
    assert.equal(node.children.filter(n => n.tagName === 'CIRCLE').length,1);
  }
});

test('inspector leads with a clean reason and retains historical errors after recovery', async () => {
  const boot = fixture();
  boot.coglets = [{name:'product',health:'failed',internal:{state:{last_error:'host.cancel deadline <test>'}}}];
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  await nodeFor(h,'product').fire('click');
  const inspector = cogletInspector(h);
  const pill = () => inspector.firstChild;
  assert.equal(pill().className,'fd-coglet-line');
  assert.equal(pill().dataset.health,'error');
  assert.match(inspector.textContent,/host.cancel deadline <test>/);
  assert.equal(walk(inspector.firstChild).some(n => n.tagName === 'TEST'),false);
  h.event('coglet.status',{...boot.coglets[0],health:'healthy'});
  assert.match(inspector.textContent,/host.cancel/);
  assert.equal(pill().dataset.health,'healthy');
  assert.equal(nodeFor(h,'product').getAttribute('data-health'),'healthy');
});

test('state changes within the same severity repaint pills and top-level reasons', async () => {
  const boot = fixture(); boot.coglets = [{name:'product',status:'error',reason:'bad turn'}];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  await nodeFor(h,'product').fire('click');
  assert.match(cogletInspector(h).textContent,/bad turn/);
  h.event('coglet.status',{name:'product',status:'stopped',last_error:{message:'Disconnected'}});
  assert.match(nodeFor(h,'product').getAttribute('aria-label'),/stopped/);
  assert.match(cogletInspector(h).textContent,/Disconnected/);
});

test('unavailable projections retain their availability in Inspector JSON', async () => {
  const boot = fixture(), copies = [];
  boot.coglets = [{name:'memory/profile',health:'projected',available:false}];
  const h = harness({boot,clipboard:{writeText:async value => copies.push(JSON.parse(value))}});
  await h.$('bus-toggle').fire('click');
  await nodeFor(h,'memory/profile').fire('click');
  const inspector = cogletInspector(h);
  assert.equal(inspector.firstChild.dataset.health,'error');
  assert.match(inspector.textContent,/ProjectionUnavailable/);
  assert.equal(inspector.querySelector('.fd-copy'),null);
  assert.match(inspector.textContent,/Projection.*Unavailable/s);
});

test('redecorating a retained Bus row leaves exactly one correlation toggle', async () => {
  const boot = fixture();
  boot.coglets = [{name:'product',health:'healthy'},{name:'paper',health:'healthy'}];
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  h.event('bus',{event:{type:'mc.goto',source:'product',target:'paper'}});
  const summary = h.$('bus-waterfall').firstChild.firstChild;
  // Exercise the host's delegated decoration with the same vendor row twice.
  const root = h.$('shared-inspector'), target = nodeFor(h,'product');
  await root.fire('click',{target});
  await root.fire('keydown',{target,key:'Enter'});
  assert.equal(h.$('bus-waterfall').firstChild.firstChild,summary);
  await summary.fire('click');
  assert.equal(summary.getAttribute('aria-pressed'),'true');
  await summary.fire('click');
  assert.equal(summary.getAttribute('aria-pressed'),'false');
});
