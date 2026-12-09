import test from "node:test";
import assert from "node:assert/strict";
import { commandOf, fastLoop, policyIO, runFastLoop } from "./daemon.mjs";

const body = "h_live", owner = "p_owner";
const helper = { body, name: "Pip", owner: { player: owner }, capabilities: { ops: ["mc.follow", "mc.stop", "mc.dig"] } };
const live = { app: { id: "craftmax" }, connected: true, actuators: [
  { name: "mc_follow", args: { anyOf: [{ properties: { wait_for: { enum: ["started", "completed"] } } }] } },
  { name: "mc_stop" }, { name: "mc_dig" },
] };
const state = { body, seq: 1, at: 1000, data: { owner: { online: true, pos: { x: 10, y: 64, z: 2 } }, pos: { x: 9, y: 64, z: 2 } } };
const reading = (bodies = [state]) => ({ sensor: "mc_state", seq: 1, value: { bodies } });
const message = (text, id = text) => ({ id, session: "chat", text, context: { body } });
function fixture(overrides = {}) {
  const calls = [], errors = [];
  let time = 1000;
  const io = { async call(call) {
    calls.push(structuredClone(call));
    if (overrides[call.command]) return overrides[call.command](call);
    if (call.command === "pull") return { bodies: [helper] };
    if (call.command === "registry") return { apps: [live] };
    if (call.command === "act") return { source: "adapter", result: { status: "done" } };
    return "Sent.";
  } };
  const loop = fastLoop({ io, body, owner, now: () => time, wallNow: () => time, onError: (error) => errors.push(error) });
  loop.sense(reading());
  return { ...loop, calls, errors, io, advance: (ms) => { time += ms; } };
}
const acts = (f) => f.calls.filter((c) => c.command === "act");
const prompts = (f) => f.calls.filter((c) => c.command === "prompt");
const note = (f) => f.calls.filter((c) => c.command === "pass").at(-1).text;

test("follow, stop and dig route once to mc_* with zero builder or model wakes", async () => {
  const f = fixture();
  for (const text of ["have Pip follow me", "Pip stop", "dig 1 64 -2"]) await f.handle(message(text));
  assert.deepEqual(acts(f).map((c) => c.name), ["mc_follow", "mc_stop", "mc_dig"]);
  assert.deepEqual(acts(f)[0].args, { body, deadline_s: 30, args: { player: owner, dist: 3, seconds: 30 }, wait_for: "started" });
  assert.deepEqual(acts(f)[2].args.args, { x: 1, y: 64, z: -2 });
  assert.equal(prompts(f).length, 0);
  assert.equal(f.calls.some((c) => ["ask", "complete"].includes(c.command)), false);
  assert.equal(f.calls.filter((c) => c.command === "pass").length, 3);
  assert.deepEqual(f.state().data.owner.pos, { x: 10, y: 64, z: 2 });
});
test("started observation stays started, never completion; a rejected receipt stays rejected", async () => {
  const f = fixture({ act: () => ({ source: "observation", status: "started" }) });
  await f.handle(message("follow me"));
  assert.match(note(f), /; started\./);
  assert.doesNotMatch(note(f), /; done\./);
  const refused = fixture({ act: () => ({ source: "connector", status: "rejected", code: "rate_limited" }) });
  await refused.handle(message("stop"));
  assert.match(note(refused), /not confirmed successful/);
  assert.equal(prompts(refused).length, 0);
});
test("terminal success is read from the real adapter receipt envelope, not a local or invented status", async () => {
  const f = fixture();
  await f.handle(message("stop"));
  assert.match(note(f), /; done\./);
  for (const result of [{ source: "local", result: { status: "done" } }, { source: "adapter", status: "done" }]) {
    const local = fixture({ act: () => result });
    await local.handle(message("stop"));
    assert.match(note(local), /not confirmed successful/);
    assert.equal(prompts(local).length, 0);
  }
});
test("only genuine skill/capability gaps prompt builder asynchronously; repeated gaps coalesce", async () => {
  let release;
  const f = fixture({ prompt: () => new Promise((resolve) => { release = resolve; }) });
  await f.handle(message("have Pip dance", "a")); // must finish while builder ACK remains unresolved
  await f.handle(message("have Pip dance", "b"));
  assert.equal(prompts(f).length, 1);
  assert.match(prompts(f)[0].text, /missing_skill/);
  assert.equal(acts(f).length, 0);
  assert.match(note(f), /no action was sent/);
  release("Sent."); await f.pending();
  const missing = fixture({ registry: () => ({ apps: [{ ...live, actuators: [] }] }) });
  await missing.handle(message("follow me")); await missing.pending();
  assert.equal(prompts(missing).length, 1);
  assert.match(prompts(missing)[0].text, /missing_capability/);
  assert.equal(acts(missing).length, 0);
});
test("ordinary chat, negations, unknown target and malformed known commands never act or wake builder", async () => {
  const f = fixture();
  for (const text of ["hello", "Pip, hello", "Pip dance", "Pip thanks", "have Pip hello", "don't follow me", "have Pip don't follow me", "have Pip follow me if safe", "have Bob follow me",
    "have Pip dig bananas", "dig 1 9000 2", "have Pip stop and dig 1 2 3", "did Pip stop?", "say follow me"]) {
    await f.handle(message(text));
  }
  assert.equal(acts(f).length, 0);
  assert.equal(prompts(f).length, 0);
});
test("ownership, live body, context body and live registration are required", async () => {
  for (const catalog of [[], [{ ...helper, owner: { player: "another-owner" } }]]) {
    const f = fixture({ pull: () => ({ bodies: catalog }) });
    await f.handle(message("follow me"));
    assert.equal(acts(f).length, 0); assert.equal(prompts(f).length, 0);
  }
  const f = fixture();
  await f.handle({ ...message("follow me"), context: { body: "h_someone_else" } });
  assert.equal(acts(f).length, 0);
  const offline = fixture({ registry: () => ({ apps: [{ ...live, connected: false }] }) });
  await offline.handle(message("follow me"));
  assert.equal(acts(offline).length, 0); assert.equal(prompts(offline).length, 0);
});
test("subscriptions replace snapshots, clear gone bodies, expire stale state, and preserve stop", async () => {
  const f = fixture();
  f.advance(3001);
  await f.handle(message("follow me", "stale"));
  assert.equal(acts(f).length, 0);
  f.sense(reading([{ ...state, data: { ...state.data, owner: { online: true, pos: { x: 11, y: 64, z: 2 } } } }]));
  assert.equal(f.state().data.owner.pos.x, 11);
  f.sense(reading([])); assert.equal(f.state(), null);
  await f.handle(message("dig 1 64 2"));
  assert.equal(acts(f).length, 0);
  await f.handle(message("stop")); assert.equal(acts(f).length, 1);
  f.sense(reading()); f.invalidate(); assert.equal(f.state(), null);
  f.sense({ sensor: "other", value: { bodies: [state] } }); assert.equal(f.state(), null);
  assert.equal(prompts(f).length, 0);
});
test("timeout is outcome-unknown: no replay, duplicate dispatch or builder wake", async () => {
  const f = fixture({ act: () => { throw new Error("timeout"); } });
  await f.handle(message("stop", "same"));
  await f.handle(message("stop", "same"));
  assert.equal(acts(f).length, 1);
  assert.equal(f.errors.length, 1);
  assert.match(note(f), /delivery may be unknown/);
  assert.equal(prompts(f).length, 0);
});
test("updates to another body do not refresh pinned state; initial cached state keeps its real age", async () => {
  const f = fixture();
  f.advance(5000);
  const other = { ...state, body: "h_other", seq: 2, at: 6000 };
  f.sense(reading([state, other]));
  await f.handle(message("dig 1 64 2", "stale-snapshot"));
  assert.equal(acts(f).length, 0);
  f.invalidate(); f.sense(reading([state, other]));
  await f.handle(message("follow me", "old-initial"));
  assert.equal(acts(f).length, 0);
  f.sense(reading([{ ...state, seq: 2, at: 6000 }, other]));
  await f.handle(message("dig 1 64 2", "fresh-body"));
  assert.equal(acts(f).length, 1);
  assert.equal(prompts(f).length, 0);
});
test("malformed and future observations never become fresh authority", async () => {
  for (const changed of [{ seq: undefined }, { at: undefined }, { seq: 0 }, { at: 1001 }]) {
    const f = fixture();
    f.sense(reading([{ ...state, ...changed }]));
    await f.handle(message("follow me"));
    assert.equal(acts(f).length, 0);
    assert.equal(prompts(f).length, 0);
  }
});
test("an in-flight command does not become an unbounded command queue", async () => {
  let release;
  const f = fixture({ act: () => new Promise((resolve) => { release = resolve; }) });
  const first = f.handle(message("follow me", "one"));
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  await f.handle(message("dig 1 64 2", "two"));
  assert.equal(acts(f).length, 1);
  assert.match(note(f), /in flight/);
  release({ source: "observation", status: "started" }); await first;
});
test("the daemon subscribes and listens concurrently; subscription failure invalidates and aborts both", async () => {
  const streams = [];
  const f = fixture();
  const io = { ...f.io, stream: async (call, receive, signal) => {
    streams.push(call);
    if (call.command === "subscribe") { receive(reading()); await new Promise((resolve) => setImmediate(resolve)); throw new Error("closed"); }
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
  } };
  await assert.rejects(runFastLoop({ io, config: { body, owner } }), /closed/);
  assert.deepEqual(streams.map((c) => c.command), ["subscribe", "listen"]);
  assert.equal(streams[0].name, "mc_state");
});
test("all second commands, including stop, are refused through discovery, registry and act; never queued", async () => {
  for (const boundary of ["pull", "registry", "act"]) {
    for (const second of ["follow me", "stop", "dig 1 64 2"]) {
      let release;
      const value = boundary === "pull" ? { bodies: [helper] } : boundary === "registry"
        ? { apps: [live] } : { source: "adapter", result: { status: "done" } };
      const f = fixture({ [boundary]: () => new Promise(resolve => { release = () => resolve(value); }) });
      const first = f.handle(message("follow me", "first"));
      while (!release) await new Promise(resolve => setImmediate(resolve));
      await f.handle(message(second, "second"));
      assert.match(note(f), /in flight/);
      assert.equal(acts(f).length, boundary === "act" ? 1 : 0);
      release(); await first;
      await f.handle(message(second, "second")); // same ID stays consumed after busy clears
      assert.deepEqual(acts(f).map(c => c.name), ["mc_follow"]);
      assert.equal(prompts(f).length, 0);
    }
  }
});
test("gap dedupe expires exactly at 60 seconds for skills and capabilities", async () => {
  for (const capability of [false, true]) {
    const f = fixture(capability ? { registry: () => ({ apps: [{ ...live, actuators: [] }] }) } : {});
    const text = capability ? "follow me" : "have Pip dance";
    await f.handle(message(text, "first")); await f.pending();
    f.advance(59_999);
    await f.handle(message(text, "merged")); await f.pending();
    assert.equal(prompts(f).length, 1);
    f.advance(1);
    await f.handle(message(text, "expired")); await f.pending();
    assert.equal(prompts(f).length, 2);
    assert.equal(acts(f).length, 0);
  }
});
test("at most 32 distinct gap keys per run, shared by skill and capability requests", async () => {
  const f = fixture({ registry: () => ({ apps: [{ ...live, actuators: [] }] }) });
  for (let i = 0; i < 31; i++) await f.handle(message(`have Pip dance ${i}`));
  await f.handle(message("follow me")); // capability is the 32nd distinct key
  await f.handle(message("stop"));
  await f.handle(message("have Pip sing"));
  f.advance(60_000);
  await f.handle(message("have Pip another dance"));
  await f.pending();
  assert.equal(prompts(f).length, 32);
  assert.match(prompts(f).at(-1).text, /missing_capability/);
  assert.equal(acts(f).length, 0);
});
test("stopping the daemon fences a request still resolving its live registry, including stop", async () => {
  let release;
  const f = fixture({ registry: () => new Promise((resolve) => { release = resolve; }) });
  const handling = f.handle(message("stop"));
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  f.stop();
  release({ apps: [live] }); await handling;
  assert.equal(acts(f).length, 0);
  assert.equal(f.state(), null);
  f.sense(reading()); assert.equal(f.state(), null);
  assert.equal(prompts(f).length, 0);
});
test("policy HTTP client preserves authentication, arguments, and stream chunk boundaries", async () => {
  const calls = [];
  const io = policyIO({ url: "http://fixture/policy", token: "policy-token", fetcher: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, token: options.headers["x-aide-token"], body });
    if (body.command === "act") return Response.json({ result: { status: "done" } });
    return new Response(new ReadableStream({ start(controller) {
      for (const text of ['{"reading":', JSON.stringify(reading()) + '}\n\n', '{"note":"offline"}\n']) controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    } }));
  } });
  await io.call({ command: "act", name: "mc_stop", args: { body, args: {} } });
  const received = [];
  await assert.rejects(io.stream({ command: "subscribe" }, (value) => received.push(value)), /ended/);
  assert.deepEqual(received, [reading(), null]);
  assert.equal(calls[0].token, "policy-token");
  assert.deepEqual(calls[0].body.args, { body, args: {} });
});
test("policy refuses invalid config and parses literal helper names, not regular expressions", () => {
  assert.throws(() => fastLoop({ io: {}, body: "not-a-body", owner }), /Pin app/);
  assert.equal(commandOf("Pip+ follow me", "Pip+").actuator, "mc_follow");
  assert.equal(commandOf("Pippp follow me", "Pip+"), null);
  assert.equal(commandOf("have Pip follow me", "[AI] Pip").actuator, "mc_follow");
  assert.equal(commandOf("[AI] Pip stop", "[AI] Pip").actuator, "mc_stop");
  assert.equal(commandOf("Pip, hello", "[AI] Pip"), null);
});