---
name: craftmax-dogfood
description: Use before handing a craftmax Flightdeck demo to a human. Run the boot-up smoke scenarios.
---

# craftmax dogfood smoke

Every scenario boots a fresh isolated stack and checks BOTH in-world outcomes and Flightdeck UI/Memory/Bus quality.

Run:

    node scripts/smoke-coglet-demo.mjs --list
    node scripts/smoke-coglet-demo.mjs --scenario all            # deterministic CI mode (mock planner + block-world adapter)
    bash scripts/demo-coglet.sh --smoke                          # live: fresh Fabric 26.4 + Deck + real model (OPENAI_API_KEY / OPENROUTER_API_KEY)

Deterministic mode needs `bash examples/coglet-companion/build.sh --release`, `npm --prefix scripts/smoke-coglet ci`
and a Chrome/Chromium (`CHROME_BIN`, or `PLAYWRIGHT_USE_BUNDLED=1` after `playwright-core install chromium`).
Real Connector, Sidecar, Flightdeck and Rust/Wasm Coglets run unmodified; only the Minecraft world (`scripts/smoke-coglet/world.mjs`)
and the planner (`planner.mjs`) are stand-ins. Live mode (`--smoke`) runs S0 + S8 against the real server.

| id | what it proves |
| --- | --- |
| s0-boot | creative-sandbox, blocklist-moderation, `[AI] Pip`, 13/13 coglets healthy (incl. 4 read-only memory projections), 0 errors, Settings table + model catalog |
| s1-follow | `come here` (within reach, 1-2 natural replies, no duplicates, busy=false), `follow me` across 3 waypoints, memory/timeline + bus hops |
| s2-build-house | no questionnaire, real `mc.fill_area` done receipts, blocks in world (`mc.query`), Build Plan populated, `what happened recently?` recalled truthfully from memory/timeline |
| s8-ui-hygiene | gate run after every scenario: all panels non-empty, no raw `<pre>`, `Copy JSON` pill, no `HUD · `, integer latencies, Thought pill, no bulk panel/direct helper action controls, no page errors |

Deferred (follow-up cards, need the live world for gaze/dig/stop timing): s3-multi-build, s4-modify-structure, s5-clear-area, s6-stop-recovery, s7-memory-recall.

Pitfalls: the Fast guest has a 50 ms wall limit, so a cold first `--init` can fail with `DeadlineExceeded`; `bootMock` retries on a fresh state dir.
`scripts/smoke-coglet/*.test.mjs` are mutant checks proving the gates reject bad boots.
