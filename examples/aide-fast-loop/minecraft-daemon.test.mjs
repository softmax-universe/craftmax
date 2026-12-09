// Run the executable daemon against a real loopback policy endpoint. No game or model is simulated as real proof.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const body = "h_fixture", owner = "p_owner";
test("executable daemon subscribes, dispatches mc_follow, passes its receipt and stops cleanly", { timeout: 15_000 }, async (t) => {
  const calls = [], streams = new Map();
  let heldAct;
  let passed;
  const done = new Promise((resolve) => { passed = resolve; });
  const server = createServer(async (req, res) => {
    assert.equal(req.headers["x-aide-token"], "policy-fixture");
    let input = "";
    for await (const chunk of req) input += chunk;
    const call = JSON.parse(input); calls.push(call);
    if (["subscribe", "listen"].includes(call.command)) {
      streams.set(call.command, res);
      res.writeHead(200, { "content-type": "application/x-ndjson" }); res.flushHeaders();
      if (streams.has("subscribe") && streams.has("listen")) {
        streams.get("subscribe").write(JSON.stringify({ reading: { sensor: "mc_state", seq: 1, value: { bodies: [{ body, seq: 1, at: Date.now(), data: { owner: { online: true, pos: { x: 3, y: 64, z: 2 } } } }] } } }) + "\n");
        setTimeout(() => streams.get("listen").write(JSON.stringify({ message: { id: "command-1", session: "chat", text: "have Pip follow me" } }) + "\n"), 20);
      }
      return;
    }
    let result = "Sent.";
    if (call.command === "pull") result = { bodies: [{ body, name: "Pip", owner: { player: owner }, capabilities: { ops: ["mc.follow"] } }] };
    if (call.command === "registry") result = { apps: [{ app: { id: "craftmax" }, connected: true,
      actuators: [{ name: "mc_follow", args: { properties: { wait_for: { enum: ["started", "completed"] } } } }] }] };
    if (call.command === "act") {
      heldAct = res;
      // A later live message must get a busy refusal before the first receipt resolves.
      streams.get("listen").write(JSON.stringify({ message: { id: "command-2", session: "chat", text: "stop" } }) + "\n");
      return;
    }
    if (call.command === "pass" && call.id === "command-2") {
      assert.match(call.text, /in flight/);
      heldAct.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ result: { source: "observation", status: "started" } }));
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ result }));
    if (call.command === "pass" && call.id === "command-1") passed(call);
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const dir = mkdtempSync(join(tmpdir(), "aide-daemon-"));
  const config = join(dir, "config.json"); writeFileSync(config, JSON.stringify({ body, owner }));
  const child = spawn(process.execPath, [fileURLToPath(new URL("./daemon.mjs", import.meta.url)), config], {
    env: { ...process.env, AIDE_URL: `http://127.0.0.1:${server.address().port}/policy`, AIDE_TOKEN: "policy-fixture" },
  });
  const closed = once(child, "close");
  let stderr = ""; child.stderr.on("data", (chunk) => { stderr += chunk; });
  t.after(() => { child.kill("SIGKILL"); server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); });
  const receipt = await done;
  assert.match(receipt.text, /; started\./);
  assert.equal(calls.filter(c => c.command === "pass").length, 2);
  assert.equal(calls.filter((c) => c.command === "act").length, 1);
  assert.deepEqual(calls.find((c) => c.command === "act").args, {
    body, deadline_s: 30, args: { player: owner, dist: 3, seconds: 30 }, wait_for: "started",
  });
  assert.equal(calls.filter((c) => ["prompt", "ask", "complete"].includes(c.command)).length, 0);
  child.kill("SIGTERM");
  const [code] = await closed;
  assert.equal(code, 0, stderr);
});