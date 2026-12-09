import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from '../../../connector/node_modules/ws/wrapper.mjs';
import { Aide2Bridge } from '../../../connector/aide2.mjs';
import { Connector } from '../../../connector/index.mjs';
import { bodyId, endpoint, until } from '../../../connector/test/endpoint.mjs';
import { snapshot } from '../../../connector/test/owner-grounding-recording.mjs';
import { deckControls } from '../controls.mjs';
import { localRelay } from '../relay.mjs';

const body = bodyId(1);
const appeared = JSON.parse(readFileSync(new URL(
  '../../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url,
))).message;
const owner = appeared.params.data.owner.player;
const timeout = { timeout: 8000 };
const shownText = 'Target oak log at x=0, y=79, z=3.';

async function fixture(t, onFinalReply = () => {}) {
  const adapter = await endpoint(t, {
    hold: true, ops: appeared.params.data.capabilities.ops.filter(op => op !== 'mc.dig'),
  });
  const root = mkdtempSync(join(tmpdir(), 'deck-owner-ordering-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const server = createServer();
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => server.close());
  const address = '127.0.0.1:' + server.address().port;
  const workspace = 'owner-ordering', token = 'fixture-only';
  const relay = localRelay(server, workspace, token, { timeoutMs: 2000 });
  t.after(() => relay.close());
  const backend = new WebSocket(`ws://${address}/v2/workspaces/${workspace}/aide/2/backend`, 'aide.2');
  t.after(() => backend.terminate());
  await once(backend, 'open');

  const commands = [], responses = [], shown = [], errors = [];
  let frontendId, thread = 'shared', serial = 0;
  const send = message => backend.send(JSON.stringify({ frontend_id: frontendId, message }));
  backend.on('message', raw => {
    const { frontend_id, message } = JSON.parse(raw);
    if (!message) return;
    frontendId = frontend_id;
    if (!message.method) {
      responses.push(message);
      return;
    }
    if (['chat.send', 'chat.cancel', 'chat.history'].includes(message.method)) commands.push(message);
    send({ jsonrpc: '2.0', id: message.id,
      result: message.method === 'hello' ? { chat: { thread, last_seq: 0 } } : {} });
  });
  backend.send(JSON.stringify({ auth: { token } }));

  let now = 1000;
  const connector = new Connector({
    servers: [adapter.config], minIntervalMs: 1, now: () => now,
    log(event) {
      if (event.direction === 'to_adapter' && event.message.method === 'mc.reply') onFinalReply(relay);
    },
    textSafety: { root, context: () => ({
      owner, available: true, custody: 'fixture-generation',
      policy: { data_class: 'adult', owner_online: true, reply_allowed: true, mode: 'strict-allowlist' },
    }) },
  });
  const bridge = new Aide2Bridge({
    connector, platformURL: 'http://' + address, workspaceId: workspace, token, chatBody: body, chatOwner: owner,
    ownerChat: { send: params => relay.request('chat.send', params), live: thread => relay.ready && relay.thread === thread },
  });
  t.after(() => bridge.stop());
  const controls = deckControls({
    sidecar: { error: error => errors.push(error), shown: event => shown.push(event) },
    relay, connector, bridge, body, owner,
  });
  bridge.start();
  await until(() => bridge.ready && relay.ready && bridge.owners.get(body) === owner);

  adapter.hold = false;
  adapter.respond = (peer, request) => {
    if (request.method === 'mc.reply') {
      peer.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
        status: 'done', code: 'shown', note: '', evidence: { shown: request.params.args.text, moderation: 'passed' },
      } }));
    }
  };
  const submitDeck = async text => {
    const index = adapter.applications.length;
    now += 100;
    const pending = controls.chat(text);
    // Attach a handler before waiting for socket traffic so early refusals are observed.
    pending.catch(() => {});
    await until(() => adapter.applications.length > index);
    const request = adapter.applications[index];
    assert.equal(request.method, 'mc.query');
    assert.equal(request.params.body, body);
    assert.deepEqual(request.params.args, { what: 'owner' });
    return {
      pending,
      release(pose = snapshot) {
        adapter.latest.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
          status: 'done', code: 'queried', note: '', evidence: { what: 'owner', owner_snapshot: pose },
        } }));
      },
    };
  };
  const heard = text => {
    const peer = adapter.latest;
    const { looking_at: { x, y, z, block }, under_feet } = snapshot;
    peer.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.heard', params: {
      seq: ++peer.seq, at: Date.now(), body,
      data: {
        player: owner, data_class: 'adult', text, owner_snapshot: snapshot,
        owner_pos: { x: under_feet.x, y: under_feet.y + 1, z: under_feet.z }, looking_at: { x, y, z, block },
      },
    } }));
  };
  const reply = async (command_id, { expectSocket = true } = {}) => {
    now += 100;
    const id = 'grounding-act-' + ++serial;
    send({ jsonrpc: '2.0', id, method: 'act', params: { actuator: 'mc_grounding', args: { body, command_id, selection: 'block' } } });
    if (expectSocket) {
      await until(() => responses.some(response => response.id === id));
      return responses.find(response => response.id === id);
    }
  };
  const replies = () => adapter.applications.filter(request => request.method === 'mc.reply');
  const order = async () => {
    // A same-socket round trip drains all preceding chat frames.
    await relay.request('chat.history');
    assert.deepEqual(errors, []);
    return commands.filter(message => message.method !== 'chat.history')
      .map(message => [message.method, message.params.text]);
  };
  const turnover = async (next='replacement') => {
    const route = connector.routes.get(body);
    const epoch = bridge.epoch;
    thread = next;
    // Change the capability union to trigger a real hello without replacing the pinned route.
    const peer = adapter.latest;
    const event = structuredClone(appeared);
    Object.assign(event.params, { body: bodyId(2), seq: ++peer.seq, at: Date.now() });
    if(next==='shared') { event.method='body.gone';event.params.data={reason:'removed'}; }
    peer.send(JSON.stringify(event));
    await until(() => bridge.ready && bridge.thread === thread && relay.thread === thread);
    assert.equal(connector.routes.get(body), route);
    assert.equal(bridge.epoch, epoch);
  };
  const native=async (method,data)=>{
    const peer=adapter.latest,before=bridge.admittedCommand;
    peer.send(JSON.stringify({jsonrpc:'2.0',method,params:{seq:++peer.seq,at:Date.now(),body,data}}));
    if(method==='body.stopped' || data.owner?.online===false || data.owner?.presence_epoch)await until(()=>bridge.admittedCommand!==before);
    else await until(()=>bridge.states.get(body)?.data.owner.online===true);
  };
  return { controls, bridge, relay, commands, shown, submitDeck, heard, reply, replies, order, turnover, native };
}

for(const mode of ['stop','owner-return','coalesced-return'])test(`native ${mode} fences game token and held Deck query; fresh same target is shown`,timeout,async t=>{
  const f=await fixture(t);
  f.heard('Pip, look at this');await until(()=>f.commands.length===1);
  const oldId=f.commands[0].params.context.command_id,held=await f.submitDeck('held');
  if(mode==='stop')await f.native('body.stopped',{reason:'owner_stop',stop_epoch:'new-native-stop'});
  else {
    const state=JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.mc.state.json',import.meta.url))).message.params.data;
    state.owner.player=owner;
    if(mode==='owner-return') {
      state.owner.online=false;await f.native('mc.state',state);
      state.owner.online=true;
    } else state.owner.presence_epoch='returned-without-offline-frame';
    await f.native('mc.state',state);
  }
  held.release();await assert.rejects(held.pending,/changed|superseded/);
  assert.ok((await f.reply(oldId)).error);assert.equal(f.replies().length,0);
  const fresh=await f.submitDeck('same target after native barrier');fresh.release();await fresh.pending;
  await until(()=>f.commands.filter(m=>m.method==='chat.send').length===2);
  const nextId=f.commands.filter(m=>m.method==='chat.send')[1].params.context.command_id;
  assert.equal((await f.reply(nextId)).result.result.result.evidence.shown,shownText);
  assert.deepEqual(f.replies().map(r=>r.params.args.text),[shownText]);
});

test('newer game ingress supersedes a held Deck owner query on the shared socket', timeout, async t => {
  const f = await fixture(t);
  const prior = await f.submitDeck('prior Deck');
  prior.release();
  assert.equal((await prior.pending).accepted, true);
  await until(() => f.commands.length === 1);
  const priorId = f.commands[0].params.context.command_id;

  const old = await f.submitDeck('held Deck');
  f.heard('Pip, look at this');
  await until(() => f.commands.length === 2);
  const { command_id: gameId, owner_snapshot: gamePose } = f.commands[1].params.context;
  assert.ok(gameId && gameId !== priorId);
  assert.deepEqual(gamePose, snapshot);

  old.release();
  await assert.rejects(old.pending, /changed|superseded/);
  assert.deepEqual(await f.order(), [['chat.send', 'prior Deck'], ['chat.send', 'Pip, look at this']]);
  assert.equal(f.bridge.grounding.latest.get(body).command_id, gameId);
  assert.ok((await f.reply(priorId)).error);
  assert.equal(f.replies().length, 0);
  const current = await f.reply(gameId);
  assert.equal(current.result.result.source, 'adapter');
  assert.equal(current.result.result.result.evidence.shown, shownText);
  assert.deepEqual(f.replies().map(request => request.params.args.text), [shownText]);
});

test('real Deck Cancel invalidates both a held Deck submission and a game reply', timeout, async t => {
  let cancellation;
  const f = await fixture(t, () => { cancellation ??= f.controls.cancel(); });
  const old = await f.submitDeck('held Deck');
  f.heard('Pip, look at this');
  await until(() => f.commands.length === 1);
  const gameId = f.commands[0].params.context.command_id;
  assert.ok(gameId);
  const gameReply = await f.reply(gameId);
  assert.equal(cancellation?.accepted, true, 'Cancel ran during final native reply admission');
  assert.notEqual(gameReply.result?.result?.source, 'adapter');
  old.release();
  await assert.rejects(old.pending, /changed|superseded/);
  assert.ok((await f.reply(gameId)).error);
  assert.equal(f.bridge.grounding.latest.has(body), false);
  assert.equal(f.replies().length, 0);

  const next = await f.submitDeck('after Cancel');
  next.release();
  assert.equal((await next.pending).accepted, true);
  await until(() => f.commands.filter(m => m.method === 'chat.send').length === 2);
  const nextId = f.commands.filter(m => m.method === 'chat.send')[1].params.context.command_id;
  const nextReply = await f.reply(nextId);
  assert.equal(nextReply.result.result.source, 'adapter');
  assert.equal(nextReply.result.result.result.evidence.shown, shownText);
  assert.deepEqual(f.replies().map(request => request.params.args.text), [shownText]);
  assert.deepEqual(await f.order(), [['chat.send', 'Pip, look at this'], ['chat.cancel', undefined], ['chat.send', 'after Cancel']]);
});

test('reversed real adapter query completions retain the newest Deck command and its pose', timeout, async t => {
  const f = await fixture(t);
  const older = await f.submitDeck('older Deck');
  const newer = await f.submitDeck('newer Deck');
  const newerPose = {
    ...snapshot, pos: { ...snapshot.pos, x: 2.5 },
    looking_at: { ...snapshot.looking_at, x: 2 }, under_feet: { ...snapshot.under_feet, x: 2 },
  };
  newer.release(newerPose);
  assert.equal((await newer.pending).accepted, true);
  await until(() => f.commands.length === 1);
  const context = f.commands[0].params.context;
  older.release();
  await assert.rejects(older.pending, /changed|superseded/);
  assert.deepEqual(await f.order(), [['chat.send', 'newer Deck']]);
  assert.deepEqual(context.owner_snapshot, newerPose);
  assert.equal(f.bridge.grounding.latest.get(body).command_id, context.command_id);
});

for (const loseRelay of [false, true]) {
  test(`Deck grounding at final Connector admission with ${loseRelay ? 'real relay shutdown' : 'unchanged custody'}`, timeout, async t => {
    let custody;
    const f = await fixture(t, relay => {
      const ready = f.bridge.ready;
      if (loseRelay) relay.close();
      custody = { bridgeReady: ready, relayReady: relay.ready };
    });
    const command = await f.submitDeck('Pip, look at this');
    command.release();
    assert.equal((await command.pending).accepted, true);
    await until(() => f.commands.length === 1);
    const id = f.commands[0].params.context.command_id;
    if (loseRelay) {
      await f.reply(id, { expectSocket: false });
      await until(() => custody && !f.bridge.ready);
      assert.deepEqual(custody, { bridgeReady: true, relayReady: false });
      assert.deepEqual(f.shown, []);
      assert.deepEqual(f.replies(), []);
    } else {
      const result = await f.reply(id);
      assert.equal(result.result.result.source, 'adapter');
      assert.deepEqual(custody, { bridgeReady: true, relayReady: true });
      assert.deepEqual(f.replies().map(request => request.params.args.text), [shownText]);
      assert.deepEqual(f.shown.map(event => [event.command_id, event.text]), [[id, shownText]]);
    }
  });
}

test('real AIDE re-registration on a replacement thread revokes the old Deck token', timeout, async t => {
  const f = await fixture(t);
  const old = await f.submitDeck('previous thread');
  old.release();
  assert.equal((await old.pending).accepted, true);
  await until(() => f.commands.length === 1);
  const held=await f.submitDeck('held across thread ABA');
  await f.turnover();
  await f.turnover('shared');
  held.release();await assert.rejects(held.pending,/changed|superseded/);
  const id = f.commands[0].params.context.command_id;
  assert.ok((await f.reply(id)).error);
  assert.deepEqual(f.replies(), []);
});
