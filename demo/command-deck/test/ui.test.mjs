import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext, Script } from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { html, script } from '../ui.mjs';

function browser() {
  class Element {
    value = ''; textContent = ''; disabled = false; children = []; listeners = {};
    append(child) { this.children.push(child); }
    replaceChildren() { this.children = []; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
  }
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  get('operation').value = 'mc.goto'; get('deadline').value = '10'; get('arguments').value = '{}';
  const calls = [], sources = [];
  class EventSource {
    listeners = {};
    constructor(url) { this.url = url; sources.push(this); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
  }
  runInNewContext(script, {
    document: { getElementById: get, createElement: () => new Element() }, EventSource,
    fetch: async (url, init) => {
      calls.push({ url, data: JSON.parse(init.body) });
      return { ok: true, json: async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } }) };
    },
  });
  const render = value => sources[0].listeners.snapshot({ data: JSON.stringify(value) });
  return { get, calls, render, source: sources[0] };
}
const state = () => ({
  servers: [{ id: 'paper', ready: true, generation: 1, pending: 0 }],
  relay: { configured: true, ready: true, chat_enabled: true, chat_body: 'h_live', busy: false },
  bodies: [{ body: 'h_live', name: '<img src=x onerror=alert(1)>', kind: 'allay', capabilities: { ops: ['mc.stop', 'mc.query', 'mc.goto'] }, state: { observed: true } }],
  events: [{ type: 'chat.message', data: { role: 'assistant', text: '<script>not executable</script>' } }],
});

test('assets parse, use first-party script, render untrusted strings as text and require selection', () => {
  new Script(script);
  assert.match(html, /<script src="\/ui.js" defer>/);
  assert.doesNotMatch(html, /on(?:click|submit)=|https:\/\//i);
  const { get, render } = browser();
  render(state());
  assert.equal(get('stop').disabled, true);
  assert.equal(get('helper').children[1].textContent, '<img src=x onerror=alert(1)> · allay · h_live');
  assert.equal(get('messages').children[0].textContent, 'assistant: <script>not executable</script>');
  get('helper').value = 'h_live'; get('helper').listeners.change();
  assert.equal(get('stop').disabled, false); assert.equal(get('send').disabled, false);
});

test('controls fail closed on stream loss or disappearance and never auto-select a successor', async () => {
  const { get, render, source, calls } = browser();
  render(state()); get('helper').value = 'h_live'; get('helper').listeners.change();
  await get('query').listeners.click();
  assert.deepEqual(calls[0], { url: '/api/action', data: { body: 'h_live', op: 'mc.query', args: { what: 'inventory' }, deadline_s: 10 } });
  source.onerror(); assert.equal(get('stop').disabled, true); assert.equal(get('send').disabled, true);
  const next = state(); next.bodies[0].body = 'h_other'; render(next);
  assert.equal(get('helper').value, ''); assert.equal(get('stop').disabled, true);
  assert.equal(calls.length, 1);
});

test('chat sends once with body but no owner; invalid action JSON dispatches nothing', async () => {
  const { get, render, calls } = browser();
  render(state()); get('helper').value = 'h_live'; get('helper').listeners.change();
  get('text').value = 'hello';
  await get('chat-form').listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls[0], { url: '/api/chat', data: { body: 'h_live', text: 'hello' } });
  assert.equal(get('text').value, '');
  get('arguments').value = '{bad';
  get('action-form').listeners.submit({ preventDefault() {} });
  assert.equal(calls.length, 1);
});

test('published deck source/docs contain no private runtime names or imports', () => {
  const root = new URL('../', import.meta.url);
  const forbidden = ['soft' + 'max', 'co' + 'glet', 'co' + 'world', 'aide-' + 'harness', '/opt/' + 'aide'];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const text = readFileSync(new URL(entry.name, root), 'utf8').toLowerCase();
    for (const term of forbidden) assert.ok(!text.includes(term), `${entry.name}: private term`);
  }
});
