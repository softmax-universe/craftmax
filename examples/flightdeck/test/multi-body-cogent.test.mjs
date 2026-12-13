import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { bodyId, endpoint, until } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run.mjs';
import appeared from '../../../spec/v0.1/examples/valid/event.body.appeared.json' with { type: 'json' };

const pip = bodyId(1), dot = bodyId(2), owner = 'p_19c2b04d';
const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
const fill = (x, x2, z) => ({ x, x2, y: 64, y2: 64, z, z2: z, block: 'minecraft:stone' });
const modelStep = (skill, args) => ({ skill, args_json: JSON.stringify(args) });

function result(ws, action, body) {
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: action.id, result: body }));
}
function completeFill(ws, action) {
  const args = action.params.args, changed = [];
  for (let x = args.x; x <= args.x2; x++) for (let z = args.z; z <= args.z2; z++)
    changed.push({ pos: { x, y: args.y, z }, from: 'minecraft:air', to: args.block });
  result(ws, action, { status: 'done', code: 'area_filled', note: '', evidence: { changed, skipped: [], completed: changed.length } });
}

test('native owner brain dispatches scoped body parcels', {
  skip: !existsSync(bin) && 'Release companion unavailable', timeout: 90_000,
}, async t => {
  const adapter = await endpoint(t, { bodies: [pip, dot] });
  adapter.announce = (ws, body) => {
    const event = structuredClone(appeared.message);
    Object.assign(event.params, { body, seq: ++ws.seq, at: Date.now() });
    event.params.data.name = body === pip ? '[AI] Pip' : '[AI] Dot';
    event.params.data.capabilities.ops.push('mc.fill_area');
    ws.send(JSON.stringify(event));
  };
  const held = [], stopped = [], movements = [];
  let heldStop, holdStop = false;
  adapter.respond = (ws, action) => {
    if (action.method === 'mc.fill_area') held.push(action);
    else if (action.method === 'mc.stop') {
      stopped.push(action.params.body);
      if (holdStop) heldStop = action;
      else result(ws, action, { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } });
    } else if (action.method === 'mc.goto') {
      if (Object.keys(action.params.args ?? {}).length) result(ws, action, { status: 'done', code: 'arrived', note: '',
        evidence: { pos: { x: action.params.args.x, y: action.params.args.y, z: action.params.args.z } } });
      else movements.push(action);
    } else if (action.method === 'mc.reply') {
      result(ws, action, { status: 'done', code: 'shown', note: '', evidence: {
        shown: action.params.args.text, moderation: 'passed',
      } });
    }
  };
  const root = mkdtempSync(join(tmpdir(), 'craftmax-multi-body-')), token = join(root, 'token');
  writeFileSync(token, adapter.config.token);
  const concierge = [], plans = [];
  const runtime = await launch({ COGLET_BIN: bin, CRAFTMAX_INIT: '1', CRAFTMAX_BODY: pip, CRAFTMAX_OWNER: owner,
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root,
    LLM_MODEL: 'multi-body-fixture' }, {
    modelPort: { async dispatch(message) {
      const prompt = JSON.parse(message.payload.prompt);
      let reply;
      if (message.payload.purpose === 'native-fast-concierge') {
        concierge.push(prompt);
        const text = prompt.owner_message;
        reply = { face_reply: null, waiting_on_user: false, load_context: null,
          route_slow: { mode: text === 'Dot, stop' ? 'cancel' : 'start', intent: text, context_hint: null } };
      } else {
        plans.push(prompt);
        const text = prompt.owner_request.split('\n')[0];
        const first = !prompt.adapter_receipts_json?.length;
        reply = { action: null, disposition: 'needs_help' };
        if (first && text === 'Build two foundations')
          reply.actions = [modelStep('fill_area', fill(2, 2, 1)), modelStep('fill_area', fill(5, 5, 1))];
        if (first && text.startsWith('Build a strip'))
          reply.action = modelStep('fill_area', fill(2, 5, text.endsWith('north') ? 3 : 4));
        if (first && (text === 'Dot, come' || text === 'Pip, come')) reply.action = modelStep('come', {});
        if (text.startsWith('Build follower timeout') && plans.filter(p => p.owner_request.startsWith(text)).length <= 2) {
          if (first) reply.action = modelStep('fill_area', fill(2, 5, 7));
          else if (text.endsWith('parcel'))
            reply.actions = [modelStep('fill_area', fill(5, 5, 7)), modelStep('fill_area', fill(4, 4, 7))];
          else reply.action = modelStep('fill_area', { ...fill(5, 4, 7), hollow: true });
        }
        if (first && text.startsWith('Pip, fill test cells'))
          reply.action = modelStep('fill_area', fill(4, 5, text.endsWith('nearby') ? 8 : 7));
        if (text.startsWith('Build timeout') && plans.filter(p => p.owner_request.startsWith(text)).length <= 2) {
          reply.action = first || text.endsWith('parcel') ? modelStep('fill_area', fill(2, 5, 6)) : modelStep('come', {});
        }
      }
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } },
  });
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  const chat = text => runtime.deck.controls.chat(text);
  // CI runs this socket/model fixture alongside the entire Deck suite. Wall-clock
  // scheduling slack is not the parallelism proof: receipts stay held until BOTH sends arrive.
  const wait = condition => until(condition, 30_000);
  const idle = body => !runtime.deck.products.get(body)?.turnBusy;
  await wait(() => runtime.deck.isLive(pip) && runtime.deck.isLive(dot));
  await wait(() => idle(pip) && idle(dot));
  await chat('Build two foundations');
  await wait(() => typeof runtime.deck.products.get(pip).teamWork === 'boolean');
  assert.equal(runtime.deck.products.get(pip).teamWork, true, 'native many-body path admitted the idle sibling');
  await wait(() => held.length === 2).catch(error => {
    error.message += ' ' + JSON.stringify({ held: held.map(a => a.params.body), planCount: plans.length,
      movements: movements.map(a => ({ body: a.params.body, args: a.params.args })),
      status: [...runtime.deck.products].map(([body, product]) => ({ body, busy: product.turnBusy,
        recovery: product.needsRecovery, cancel: product.needsCancel, guestFailed: product.guestFailed, teamWork: product.teamWork })),
      errors: runtime.sidecar.view.errors.slice(-8), actions: runtime.sidecar.view.recent_events.slice(-12) });
    throw error;
  });
  assert.equal(plans.length, 1, 'workers share the first planning round');
  assert.deepEqual(concierge[0].roster.map(body => body.assignment), ['idle', 'idle']);
  const first = held.splice(0);
  assert.deepEqual(first.map(a => a.params.body).sort(), [pip, dot]);
  assert.deepEqual(first.map(a => a.params.args.x).sort(), [2, 5]);
  // Both sends reached the loopback adapter before either receipt was released.
  completeFill(adapter.latest, first[1]);
  assert.equal(idle(pip), false);
  completeFill(adapter.latest, first[0]);
  await wait(() => idle(pip));
  const settled = plans.find(p => p.owner_request.startsWith('Build two foundations') && p.adapter_receipts_json?.length);
  assert.ok(settled);
  const joined = JSON.stringify(settled.adapter_receipts_json);
  for (const action of first) assert.ok(joined.includes(action.id));
  const nativeReports = settled.adapter_receipts_json.map(text => JSON.parse(text))
    .flatMap(receipt => receipt.outcome?.result?.evidence?.reports ?? []);
  assert.ok(nativeReports.length >= 2, 'native shared memory retains both body receipts');
  assert.equal(new Set(nativeReports.map(report => report.receipt?.assignment?.body)).size, 2,
    'shared reports retain distinct native worker identities');

  await chat('Dot, where are the foundations?');
  await wait(() => plans.some(p => p.owner_request.startsWith('Dot, where')));
  const recalled = plans.find(p => p.owner_request.startsWith('Dot, where'));
  const landmarks = recalled.world_memory.builds.filter(build => build.materials.includes('minecraft:stone'));
  assert.deepEqual(landmarks.map(build => build.bounds.min.x).sort(), [2, 5]);
  assert.ok(recalled.recent_requests.some(request => request.text.startsWith('Build two foundations')));
  await wait(() => idle(dot));

  for (const [strip, command] of [['north', 'Dot, stop'], ['south', 'Dot, come']]) {
    await chat('Build a strip ' + strip);
    await wait(() => held.length === 2).catch(error => {
      error.message += ' ' + JSON.stringify({ strip, held: held.map(a => a.params),
        requests: plans.slice(-2).map(p => p.owner_request.split('\n')[0]),
        errors: runtime.sidecar.view.errors.slice(-8),
        workers: [...runtime.deck.products].map(([body, p]) => ({ body, busy: p.turnBusy,
          recovery: p.needsRecovery, cancel: p.needsCancel, failed: p.guestFailed })) });
      throw error;
    });
    const pair = held.splice(0), pipWork = pair.find(a => a.params.body === pip), dotWork = pair.find(a => a.params.body === dot);
    assert.ok(pipWork && dotWork);
    assert.equal(pipWork.params.args.x, 2);
    assert.equal(pipWork.params.args.x2, dotWork.params.args.x - 1);
    assert.equal(dotWork.params.args.x2, 5);
    await chat(command);
    await wait(() => stopped.length === (strip === 'north' ? 1 : 2));
    if (command.endsWith('come')) await wait(() => movements.length === 1);
    assert.ok(stopped.every(body => body === dot));
    assert.equal(idle(pip), false);
    assert.deepEqual(concierge.at(-1).roster.map(b => [b.body, b.assignment]), [[pip, 'active'], [dot, 'active']]);
    // Release the old Dot receipt while both Pip's build and Dot's replacement
    // movement are still held at the adapter.
    result(adapter.latest, dotWork, { status: 'cancelled', code: 'stopped', note: '', evidence: {
      changed: [], skipped: [], completed: 0,
    } });
    if (command.endsWith('come')) {
      assert.equal(idle(dot), false);
      result(adapter.latest, movements[0], { status: 'done', code: 'arrived', note: '', evidence: {
        pos: { x: 8, y: 78, z: 8 },
      } });
    }
    completeFill(adapter.latest, pipWork);
    await wait(() => idle(pip) && idle(dot));
  }
  assert.deepEqual(movements.map(action => action.params.body), [dot]);

  for (const retry of ['parcel', 'normal']) {
    await chat('Build timeout ' + retry);
    await wait(() => held.length === 2);
    const pair = held.splice(0), pipWork = pair.find(a => a.params.body === pip), dotWork = pair.find(a => a.params.body === dot);
    const before = adapter.applications.length;
    const retries = () => adapter.applications.slice(before).filter(action => action.method !== 'mc.reply');
    result(adapter.latest, pipWork, { status: 'timed_out', code: 'deadline', note: '', evidence: {
      changed: [], skipped: [], completed: 0,
    } });
    await wait(() => runtime.deck.products.get(pip).needsRecovery);
    assert.equal(runtime.deck.products.get(dot).needsRecovery, false);
    completeFill(adapter.latest, dotWork);
    await wait(() => idle(pip) || retries().length);
    assert.ok(plans.filter(p => p.owner_request.startsWith('Build timeout ' + retry)).length >= 2);
    assert.deepEqual(retries(), [], 'same-turn retry must never reach the adapter');

    const previousMoves = movements.length;
    await chat('Dot, come');
    await wait(() => movements.length === previousMoves + 1);
    assert.equal(movements.at(-1).params.body, dot);
    result(adapter.latest, movements.at(-1), { status: 'done', code: 'arrived', note: '', evidence: {
      pos: { x: 8, y: 78, z: 8 },
    } });
    holdStop = true;
    heldStop = undefined;
    const stopping = runtime.deck.controls.cancel({ body: pip });
    await wait(() => heldStop);
    assert.equal(runtime.deck.products.get(pip).needsRecovery, true);
    assert.throws(() => runtime.deck.controls.action('mc.query', { what: 'owner' }), /Stop before replacing/);
    result(adapter.latest, heldStop, { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } });
    await stopping;
    holdStop = false;
    assert.equal(runtime.deck.products.get(pip).needsRecovery, false);
    await chat('Pip, come');
    await wait(() => movements.length === previousMoves + 2);
    assert.equal(movements.at(-1).params.body, pip);
    result(adapter.latest, movements.at(-1), { status: 'done', code: 'arrived', note: '', evidence: {
      pos: { x: 8, y: 78, z: 8 },
    } });
    await wait(() => idle(pip) && idle(dot));
  }
  for (const retry of ['parcel', 'normal']) {
    const request = 'Build follower timeout ' + retry;
    await chat(request);
    await wait(() => held.length === 2).catch(error => {
      error.message += ' ' + JSON.stringify({ request, sends: held.map(a => a.params.body),
        plans: plans.slice(-3).map(p => p.owner_request.split('\n')[0]),
        workers: [...runtime.deck.products].map(([body, p]) => ({ body, busy: p.turnBusy,
          recovery: p.needsRecovery, cancel: p.needsCancel, pausing: !!p.pausing })) });
      throw error;
    });
    const pair = held.splice(0);
    const pipWork = pair.find(a => a.params.body === pip), dotWork = pair.find(a => a.params.body === dot);
    assert.deepEqual([dotWork.params.args.x, dotWork.params.args.x2], [4, 5]);
    completeFill(adapter.latest, pipWork);
    result(adapter.latest, dotWork, { status: 'timed_out', code: 'deadline', note: '', evidence: {
      changed: [], skipped: [], completed: 0,
    } });
    await wait(() => idle(pip) || held.length);
    assert.ok(plans.filter(p => p.owner_request.startsWith(request)).length >= 2);
    assert.deepEqual(held, [], 'same-turn retry must not send the uncertain region under any body');
    assert.equal(runtime.deck.products.get(dot).needsRecovery, true);
    assert.equal(runtime.deck.products.get(pip).needsRecovery, false);

    holdStop = true;
    heldStop = undefined;
    const stopping = runtime.deck.controls.cancel({ body: dot });
    await wait(() => heldStop);
    await chat('Pip, fill test cells nearby');
    await wait(() => held.length === 1);
    assert.equal(held[0].params.body, pip);
    assert.equal(held[0].params.args.z, 8);
    completeFill(adapter.latest, held.shift());
    await wait(() => idle(pip));

    await chat('Pip, fill test cells again');
    await wait(() => idle(pip) || held.length);
    assert.deepEqual(held, [], 'pending Stop must not release the region fence');
    result(adapter.latest, heldStop, { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } });
    await stopping;
    holdStop = false;
    await chat('Pip, fill test cells again');
    await wait(() => held.length === 1);
    assert.equal(held[0].params.body, pip);
    completeFill(adapter.latest, held.shift());
    await wait(() => idle(pip) && idle(dot));
  }
  for (const name of ['body/Pip', 'body/Dot']) {
    const worker = runtime.sidecar.view.coglets.find(node => node.name === name);
    assert.deepEqual(worker.internal.context.upstream, ['fast', 'slow', 'face', 'factory', 'memory']);
  }
});
