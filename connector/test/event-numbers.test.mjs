import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { unpackEvent, unpackSelectedEvent } from '../runtime/event-numbers.mjs';
const tag = value => ({ __craftmax_decimal_v1__: value });
const decimal = (mantissa = [0, 0, 195], exp = -1) => tag({ mantissa, exp });

test('decimal parsing is exact and never multiplies binary approximations', () => {
  assert.equal(unpackEvent(decimal()), 19.5);
  assert.equal(unpackEvent(decimal([0, 19333333, 333333332], -15)), 19.333333333333332);
  assert.equal(unpackEvent(decimal([0, 0, 1], -1)), 0.1);
  assert.equal(unpackEvent(decimal([0, 0, 5], -324)), 5e-324);
  assert.equal(unpackEvent(20), 20);
});

test('malformed or ambiguous markers fail closed', () => {
  for (const value of [tag(null), tag({}), { ...decimal(), extra: true },
    tag({ mantissa: [false, 0, 195], exp: -1 }), decimal([0, -1, 5]),
    decimal([0, 0, 1e9]), decimal([0, 1e8, 1]), decimal([0, 0, 0]),
    decimal([0, 0, 195], -325), decimal([0, 0, 195], 1), decimal([0, 0, 195], 1.5),
    tag({ object: [['x', 1]] }), tag({ object: [['__craftmax_decimal_v1__', 1], ['__craftmax_decimal_v1__', 2]] }),
    tag({ object: [[2, 1]] }), tag({ object: {} }), 0.1, Infinity, undefined]) {
    assert.throws(() => unpackEvent(value));
  }
});

test('selected-event inverse never touches action outcomes, controls or scope', () => {
  const request = { method: 'surface.event', params: { scope: decimal(), data: {
    kind: 'coglet.event', message: { type: 'event', body: { kind: 'mc.state', payload: { hp: decimal() } } }
  } } };
  const out = unpackSelectedEvent(request, ['mc.state']);
  assert.equal(out.params.data.message.body.payload.hp, 19.5);
  assert.equal(out.params.scope, request.params.scope);
  assert.deepEqual(request.params.data.message.body.payload.hp, decimal());
  assert.equal(unpackSelectedEvent(request, []), request);
  for (const kind of ['action.outcome', 'health', 'kill']) {
    const other = structuredClone(request);
    other.params.data.message.body.kind = kind;
    assert.equal(unpackSelectedEvent(other, ['mc.state']), other);
  }
  const outcome = structuredClone(request);
  outcome.params.data.message.body.kind = 'action.outcome';
  assert.throws(() => unpackSelectedEvent(outcome, ['action.outcome']));
});

test('decoder refuses over-deep trees', () => {
  let value = 20;
  for (let i = 0; i < 65; i++) value = [value];
  assert.throws(() => unpackEvent(value));
});

test('actual backend relay latches decode failure before later buffered lines', () => {
  const input = new PassThrough();
  const lines = createInterface({ input });
  const sent = [];
  const backend = { send: raw => sent.push(JSON.parse(raw)) };
  // Execute the actual fixture handler, not a second implementation that could
  // pass while the relay forwards post-failure private input.
  const source = readFileSync(new URL('../runtime/aide_fixture.mjs', import.meta.url), 'utf8');
  const handler = source.split('\n').find(line => line.startsWith("lines.on('line'"));
  const state = new Function('lines', 'backend', 'unpackSelectedEvent',
    `let fatal, closing=false; ${handler}; return () => fatal;`)(lines, backend, unpackSelectedEvent);
  const event = hp => JSON.stringify({ method: 'surface.event', params: { data: {
    kind: 'coglet.event', message: { type: 'event', body: { kind: 'mc.state', payload: { hp } } }
  } } });
  input.end(`${event(20)}\n${event(tag(null))}\n${event(19)}\n`);
  assert.match(state().message, /invalid decimal marker/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.params.data.message.body.payload.hp, 20);
  lines.close();
});

test('actual relay line and EOF handlers preserve a fatal nonzero exit', () => {
  const source = readFileSync(new URL('../runtime/aide_fixture.mjs', import.meta.url), 'utf8');
  const handlers = source.split('\n').filter(line => line.startsWith("lines.on("));
  // Use the actual polling loop and catch, including its post-loop check. Only
  // backend setup/teardown is replaced; EOF must arrive while that loop sleeps.
  const loop = source.slice(source.indexOf(' while(!closing){'), source.indexOf('\nfinally{'));
  for (const malformed of [false, true]) {
    const input = JSON.stringify({ method: 'surface.event', params: { data: {
      kind: 'coglet.event', message: { type: 'event', body: { kind: 'mc.state',
        payload: { hp: malformed ? tag(null) : 20 } } }
    } } });
    const script = `
      import { createInterface } from 'node:readline';
      import { PassThrough } from 'node:stream';
      import { setTimeout as sleep } from 'node:timers/promises';
      import { unpackSelectedEvent } from ${JSON.stringify(new URL('../runtime/event-numbers.mjs', import.meta.url).href)};
      const input=new PassThrough(), lines=createInterface({input});
      let fatal, closing=false;
      const backend={send:()=>console.log('sent')};
      const child={exitCode:null,signalCode:null}, end=Infinity, root='fixture';
      const state='', join=(...xs)=>xs.join('/'), existsSync=()=>false;
      ${handlers.join('\n')}
      process.nextTick(()=>input.end(${JSON.stringify(input + '\n')}));
      try { ${loop}
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script],
      { encoding: 'utf8', timeout: 5000 });
    assert.ifError(result.error);
    assert.equal(result.status, malformed ? 1 : 0, result.stderr);
    assert.equal(result.stdout.trim(), malformed ? '' : 'sent');
    if (malformed) assert.match(result.stderr, /invalid decimal marker/);
    else assert.equal(result.stderr, '');
  }
});
