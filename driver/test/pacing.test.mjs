import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ActionPacer, Connector, WireError } from '../src/client.mjs';

const limits = { actions_per_s_connection: 200, actions_per_s_body: 20,
  state_bytes_max: 16384, state_per_s_max: 20 };

class Clock {
  time = 0;
  serial = 0;
  timers = new Map();
  now = () => this.time;
  setTimer = (fn, delay) => {
    const id = ++this.serial;
    this.timers.set(id, { at: this.time + delay, fn });
    return id;
  };
  clearTimer = (id) => this.timers.delete(id);
  tick(late = 0) {
    const [id, timer] = [...this.timers].sort((a, b) => a[1].at - b[1].at)[0] ?? [];
    if (!timer) return false;
    this.timers.delete(id);
    this.time = Math.max(this.time, timer.at) + late;
    timer.fn();
    return true;
  }
}

// Independent rolling-window oracle: no reference to the pacer's spacing calculation.
function checkWindows(sent, advertised) {
  let connection = [];
  const bodies = new Map();
  for (const { at, body } of sent) {
    connection = connection.filter((time) => at - time < 1000);
    const recent = (bodies.get(body) ?? []).filter((time) => at - time < 1000);
    connection.push(at);
    recent.push(at);
    assert.ok(connection.length <= advertised.actions_per_s_connection, `connection at ${at}`);
    assert.ok(recent.length <= advertised.actions_per_s_body, `body ${body} at ${at}`);
    bodies.set(body, recent);
  }
}

test('10,000 actions / 100 bodies obey independent strict rolling windows, including delayed timers', async () => {
  const clock = new Clock();
  const pacer = new ActionPacer(limits, clock);
  const sent = [];
  const pending = Array.from({ length: 10_000 }, (_, i) => {
    // Alternating round-robin and same-body runs exercise both admission constraints.
    const body = `h_${i < 5000 ? i % 100 : Math.floor((i - 5000) / 50)}`;
    return pacer.enqueue(body, () => { sent.push({ at: clock.time, body }); return i; });
  });
  let ticks = 0;
  while (clock.tick(++ticks % 137 === 0 ? 1600 : 0)) {}
  assert.equal(sent.length, 10_000);
  assert.equal(new Set(sent.map((s) => s.body)).size, 100);
  assert.deepEqual(await Promise.all(pending), Array.from({ length: 10_000 }, (_, i) => i));
  checkWindows(sent, limits);
  pacer.close();
});

test('negotiated rates, early timer wakeups and no idle burst', async () => {
  const clock = new Clock();
  const custom = { ...limits, actions_per_s_connection: 7, actions_per_s_body: 3 };
  const pacer = new ActionPacer(custom, clock);
  const sent = [];
  const pending = Array.from({ length: 80 }, (_, i) => pacer.enqueue(i % 2, () => sent.push({ at: clock.time, body: i % 2 })));
  // Simulate a timer firing early. It must re-check, not send against a reservation.
  const [id, early] = [...clock.timers][0];
  clock.timers.delete(id);
  early.fn();
  assert.equal(sent.length, 1);
  while (clock.tick()) {}
  await Promise.all(pending);
  clock.time += 5000;
  const tail = [pacer.enqueue(0, () => sent.push({ at: clock.time, body: 0 })),
    pacer.enqueue(1, () => sent.push({ at: clock.time, body: 1 }))];
  assert.equal(sent.length, 81);
  while (clock.tick()) {}
  await Promise.all(tail);
  checkWindows(sent, custom);
});

test('synchronous serialization/send stalls cannot compress actual send intervals', async () => {
  const clock = new Clock();
  const pacer = new ActionPacer(limits, clock);
  const sent = [];
  const first = pacer.enqueue('h', () => {
    clock.time += 80; // synchronous work before the actual socket send
    sent.push({ at: clock.time, body: 'h' });
  });
  const second = pacer.enqueue('h', () => sent.push({ at: clock.time, body: 'h' }));
  assert.equal(sent.length, 1);
  while (clock.tick()) {}
  await Promise.all([first, second]);
  assert.ok(sent[1].at - sent[0].at >= 55);
  checkWindows(sent, limits);
  pacer.close();
});

test('all four hello limits are required positive integers', () => {
  for (const key of Object.keys(limits)) {
    for (const value of [undefined, null, 0, -1, 1.5, '20', Infinity]) {
      assert.throws(() => new ActionPacer({ ...limits, [key]: value }), /positive integer/);
    }
  }
  assert.throws(() => new ActionPacer(), /hello.limits/);
});

test('close cancels queued work, and send failure does not cause retries or block later admissions', async () => {
  const clock = new Clock();
  const pacer = new ActionPacer(limits, clock);
  let calls = 0;
  await assert.rejects(pacer.enqueue('h', () => { calls++; throw new Error('send failed'); }), /send failed/);
  const later = pacer.enqueue('h', () => ++calls);
  while (clock.tick()) {}
  assert.equal(await later, 2);
  const queued = pacer.enqueue('h', () => calls++);
  const rejected = assert.rejects(queued, /closed/);
  pacer.close();
  await rejected;
  await assert.rejects(pacer.enqueue('h', () => calls++), /closed/);
  assert.equal(clock.timers.size, 0);
  assert.equal(calls, 2);
});

// behavior: sdk.pacing-history-bound
 test('departed body churn retains only unexpired windows and never evicts a live same-body window', async () => {
  const clock = new Clock();
  const pacer = new ActionPacer(limits, clock);
  const sent = [];
  for (let i = 0; i < 2000; i++) {
    const body = `departed_${i}`;
    const pending = pacer.enqueue(body, () => sent.push({ at: clock.time, body }));
    while (clock.tick(i % 137 === 0 ? 1600 : 0)) {}
    await pending;
    assert.ok(pacer.lastBody.size <= 6, `history at ${i}: ${pacer.lastBody.size}`);
  }
  clock.time += 5000; // idle expiry is collected on the next admission, no idle timer
  await pacer.enqueue('live', () => sent.push({ at: clock.time, body: 'live' }));
  assert.deepEqual([...pacer.lastBody.keys()], ['live']);
  const start = clock.time;
  for (let i = 0; i < 4; i++) {
    const body = `unused_${i}`;
    const pending = pacer.enqueue(body, () => sent.push({ at: clock.time, body }));
    while (clock.tick()) {}
    await pending;
  }
  assert.equal(pacer.lastBody.get('live'), start);
  const again = pacer.enqueue('live', () => sent.push({ at: clock.time, body: 'live' }));
  const [id, early] = [...clock.timers][0];
  clock.timers.delete(id);
  early.fn();
  assert.equal(sent.at(-1).body, 'unused_3');
  while (clock.tick()) {}
  await again;
  assert.equal(sent.at(-1).at - start, pacer.bodyGap);
  checkWindows(sent, limits);
  pacer.close();
  assert.equal(pacer.lastBody.size, 0);
});

// behavior: sdk.pacing-history-bound
test('deferred release prunes old history and anchors the live body at actual release', async () => {
  const clock = new Clock();
  const pacer = new ActionPacer(limits, clock);
  const sent = [];
  await pacer.enqueue('departed', () => sent.push({ at: clock.time, body: 'departed' }));
  let release;
  const text = pacer.enqueue('text', done => { release = done; }, { deferred: true });
  while (clock.tick()) {}
  await text;
  const next = pacer.enqueue('text', () => sent.push({ at: clock.time, body: 'text' }));
  clock.time += 5000;
  sent.push({ at: clock.time, body: 'text' });
  release();
  release(); // duplicate release must not shift the window
  assert.deepEqual([...pacer.lastBody], [['text', clock.time]]);
  await Promise.resolve();
  while (clock.tick()) {}
  await next;
  assert.equal(sent.at(-1).at - sent.at(-2).at, pacer.bodyGap);
  checkWindows(sent, limits);
  pacer.close();
  assert.equal(pacer.lastBody.size, 0);
});

// behavior: sdk.pacing-history-bound
test('reentrant close and late deferred release cannot repopulate pacing history', async () => {
  for (const deferred of [false, true]) {
    const clock = new Clock();
    const pacer = new ActionPacer(limits, clock);
    let release;
    await pacer.enqueue('closed', done => { release = done; pacer.close(); }, { deferred });
    assert.equal(pacer.lastBody.size, 0);
    release?.();
    await Promise.resolve();
    assert.equal(pacer.lastBody.size, 0);
    assert.equal(clock.timers.size, 0);
    await assert.rejects(pacer.enqueue('later', () => assert.fail('sent after close')), /closed/);
  }
});

function mockSocket(t, { advertised = limits, respond = true } = {}) {
  const hello = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/hello.result.json', import.meta.url))).message.result;
  class Socket extends EventTarget {
    static instance;
    sent = [];
    constructor() {
      super();
      Socket.instance = this;
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    send(raw) {
      const msg = JSON.parse(raw);
      this.sent.push({ msg, at: performance.now() });
      if (msg.method === 'hello') {
        this.reply(msg.id, { ...hello, limits: { ...hello.limits, ...advertised } });
      } else if (respond) {
        this.reply(msg.id, { status: 'ok' });
      }
    }
    reply(id, result) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ jsonrpc: '2.0', id, result }) })));
    }
    disconnect() {
      const event = new Event('close');
      Object.assign(event, { code: 1006, reason: 'lost' });
      this.dispatchEvent(event);
    }
    close() { this.disconnect(); }
  }
  return Socket;
}

test('Connector hello/act integration: opt-in pacing covers stop, sends before timeout starts, preserves IDs/deadlines', async (t) => {
  const Socket = mockSocket(t);
  // strict:false isolates pacing from parallel schema edits and the minimal mocked action results.
  const client = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', pace: true, strict: false });
  t.after(() => client.close());
  assert.ok((await client.connect()).limits.actions_per_s_body === 20);
  const actions = [client.act('mc.goto', 'h', { x: 1, y: 2, z: 3 }, { id: 'first', deadline_s: 2, timeoutMs: 15 }),
    client.act('mc.stop', 'h', {}, { id: 'stop', deadline_s: 3, timeoutMs: 15 }),
    client.act('mc.stop', 'other', {}, { id: 'other', timeoutMs: 15 })];
  await Promise.all(actions); // second waits >=55ms, well beyond its response timeout
  const sent = Socket.instance.sent.filter(({ msg }) => msg.method !== 'hello');
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.map(({ msg }) => msg.id), ['first', 'stop', 'other']);
  assert.equal(sent[1].msg.params.deadline_s, 3);
  assert.deepEqual(sent[0].msg.params.args, { x: 1, y: 2, z: 3 });
  assert.ok(sent[1].at - sent[0].at >= 55);
  assert.ok(sent[2].at - sent[1].at >= 10);
  checkWindows(sent.map(({ at, msg }) => ({ at, body: msg.params.body })), limits);
});

test('Connector default act and raw request remain unpaced even while paced actions queue', async (t) => {
  const Socket = mockSocket(t);
  const raw = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', strict: false });
  await raw.connect();
  const first = raw.act('mc.stop', 'h');
  const second = raw.act('mc.stop', 'h');
  assert.equal(Socket.instance.sent.length, 3);
  await Promise.all([first, second]);
  raw.close();
  const paced = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', pace: true, strict: false });
  t.after(() => paced.close());
  await paced.connect();
  const a = paced.act('mc.stop', 'h');
  const b = paced.act('mc.stop', 'h');
  const request = paced.request('mc.stop', { body: 'h', deadline_s: 10, args: {} });
  assert.equal(Socket.instance.sent.length, 3); // hello, first act, raw request
  await Promise.all([a, b, request]);
});

for (const local of [true, false]) {
  test(`Connector rejects queued actions on ${local ? 'local close' : 'disconnect'} without sending`, async (t) => {
    const Socket = mockSocket(t);
    const client = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', pace: true, strict: false });
    await client.connect();
    const first = client.act('mc.stop', 'h');
    const queued = client.act('mc.stop', 'h');
    const rejected = assert.rejects(queued, /closed/);
    await first;
    if (local) client.close(); else Socket.instance.disconnect();
    await rejected;
    await assert.rejects(client.act('mc.stop', 'h'), /closed/);
    assert.equal(Socket.instance.sent.length, 2);
    assert.equal(client.pacer.timer, null);
  });
}

test('paced act requires hello and rejects missing negotiated limits', async (t) => {
  const Socket = mockSocket(t, { advertised: { ...limits, state_per_s_max: undefined } });
  const client = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', pace: true, strict: false });
  t.after(() => client.close());
  await assert.rejects(client.act('mc.stop', 'h'), /successful hello/);
  await assert.rejects(client.connect(), WireError);
});

test('adapter errors are returned once, never retried', async (t) => {
  const Socket = mockSocket(t, { respond: false });
  const client = new Connector({ WebSocket: Socket, url: 'ws://mock', token: 'test', pace: true, strict: false });
  t.after(() => client.close());
  await client.connect();
  const result = client.act('mc.stop', 'h', {}, { id: 'rejected' });
  Socket.instance.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
    jsonrpc: '2.0', id: 'rejected', error: { code: -32000, message: 'refused' },
  }) }));
  assert.equal((await result).error.message, 'refused');
  assert.equal(Socket.instance.sent.length, 2);
});
