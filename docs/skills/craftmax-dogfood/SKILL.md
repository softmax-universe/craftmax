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
| s8-ui-hygiene | gate run after every scenario: all panels non-empty, no raw `<pre>`, `Copy JSON` pill, no `HUD · `, integer latencies, Thought pill, no page errors |

Deferred (follow-up cards, need the live world for gaze/dig/stop timing): s3-multi-build, s4-modify-structure, s5-clear-area, s6-stop-recovery, s7-memory-recall.

## Build Quality Library (30 builds, 5 tiers)

`evals/build-quality/catalog/` holds a deterministic 30-entry build & composition benchmark: tier 1 small objects
(`park-bench`, `street-lamp`, `well`, `campfire-seating`, `gazebo-mini`, `oak-tree-custom`), tier 2 sculptures & landmarks
(`stone-fountain`, `christmas-tree`, `stone-archway`, `windmill-tower`, `clock-tower`, `pixel-statue-creeper`), tier 3 medium
buildings (`starter-cottage`, `furnished-cabin`, `blacksmith-forge`, `greenhouse`, `boathouse-dock`, `watchtower`), tier 4 large
buildings & venues (`barn-and-silo`, `library-hall`, `two-story-villa`, `suspension-bridge`, `amphitheater`, `lighthouse`) and
tier 5 multi-object compositions (`town-square`, `large-park`, `mountain-retreat-center`, `homestead-farmstead`, `harbor-market`,
`connected-twin-houses`). Each entry has `prompt`, `expectedBounds`, `materials`, `hardChecks` (+ `components` for compositions)
and an offline reference blueprint validated by `evals/build-quality/checks.mjs` (`npm --prefix evals test`, zero network).

Select builds for a live/nightly smoke or dogfood run (the prompt to give the builder is `entry.prompt`):

    node evals/build-quality/catalog/run.mjs --list                # id, tier, size class, prompt
    node evals/build-quality/catalog/run.mjs --case lighthouse     # one build (offline reference check)
    node evals/build-quality/catalog/run.mjs --tier 5 [--json]     # a whole tier (1..5); --all for every build

Programmatic: `import {selectEntries,caseSpec} from 'evals/build-quality/catalog/index.mjs'`; `selectEntries({case:id})` /
`selectEntries({tier:n})`, then score the captured world with `checkCapture(capture, caseSpec(entry))`. Live harnesses should
pass `--case <id>` / `--tier <1..5>` through to this selector. Regenerate thresholds only deliberately with
`node evals/build-quality/catalog/generate-specs.mjs`.

Pitfalls: the Fast guest has a 50 ms wall limit, so a cold first `--init` can fail with `DeadlineExceeded`; `bootMock` retries on a fresh state dir.
`scripts/smoke-coglet/*.test.mjs` are mutant checks proving the gates reject bad boots.
