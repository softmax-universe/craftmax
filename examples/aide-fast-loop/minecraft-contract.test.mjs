// Canonical in-repo spec/v0.1 schemas, not a policy-shaped mock contract.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "../../driver/node_modules/ajv/dist/2020.js";
import { fastLoop } from "./daemon.mjs";
const contract = (file) => JSON.parse(readFileSync(new URL(`../../spec/v0.1/${file}`, import.meta.url)));
const ajv = new Ajv2020({ strict: false, allErrors: true });
const defs = contract("defs.json"); ajv.addSchema(defs);
const validate = Object.fromEntries(["follow", "stop", "dig"].map((op) => [op, ajv.compile(contract(`ops/mc.${op}.json`))]));
const checkState = ajv.compile(contract("events/mc.state.json"));
const example = contract("examples/valid/action.mc.follow.json").message.params;
const observation = contract("examples/valid/event.mc.state.json").message.params;

test("upstream player IDs initialize and every dispatched payload passes the actual CraftMax wire schema", async () => {
  assert.equal(validate.follow(example), true);
  assert.equal(checkState(observation), true);
  assert.throws(() => fastLoop({ io: {}, body: example.body, owner: "12345678-1234-1234-1234-123456789abc" }), /p_ owner/);
  const calls = [];
  const loop = fastLoop({ body: example.body, owner: example.args.player, now: () => 0, wallNow: () => observation.at, io: {
    async call(call) {
      calls.push(call);
      if (call.command === "pull") return { bodies: [{ body: example.body, name: "Pip", owner: { player: example.args.player }, capabilities: { ops: ["mc.follow", "mc.stop", "mc.dig"] } }] };
      if (call.command === "registry") return { apps: [{ app: { id: "craftmax" }, connected: true,
        actuators: ["follow", "stop", "dig"].map((op) => ({ name: `mc_${op}`, args: contract(`ops/mc.${op}.json`) })) }] };
      if (call.command === "act") {
        const check = validate[call.name.slice(3)];
        assert.equal(check(call.args), true, JSON.stringify(check.errors));
        return { source: "adapter", result: { status: "done" } };
      }
      return "Passed on.";
    },
  } });
  loop.sense({ sensor: "mc_state", seq: 1, value: { bodies: [observation] } });
  for (const text of ["follow me", "stop", "dig 12 80 8"]) await loop.handle({ id: text, session: "chat", text });
  assert.deepEqual(calls.filter((c) => c.command === "act").map((c) => c.name), ["mc_follow", "mc_stop", "mc_dig"]);
  for (const call of calls.filter((c) => c.command === "act")) {
    const check = validate[call.name.slice(3)];
    assert.equal(check(call.args), true, JSON.stringify(check.errors));
  }
  assert.equal(calls.some((c) => c.command === "prompt"), false);
});

test("config ID length and prefix bounds match the upstream definitions", () => {
  const bodyCheck = ajv.compile({ ...defs.$defs.body_id });
  const playerCheck = ajv.compile({ ...defs.$defs.player_id });
  for (const size of [1, 70, 71]) {
    const body = `h_${"a".repeat(size)}`, owner = `p_${"b".repeat(size)}`;
    const valid = bodyCheck(body) && playerCheck(owner);
    if (valid) assert.doesNotThrow(() => fastLoop({ io: {}, body, owner }));
    else assert.throws(() => fastLoop({ io: {}, body, owner }), /Pin app/);
  }
});