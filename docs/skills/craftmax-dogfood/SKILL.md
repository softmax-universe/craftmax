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
| s9-steering | held in-flight op: owner adjustment immediately visible in Flightdeck with steering badge; next planner prompt + memory/timeline include it; remaining batch cancelled (mock mode only) |
| s8-ui-hygiene | gate run after every scenario: all panels non-empty, no raw `<pre>`, `Copy JSON` pill, no `HUD · `, integer latencies, Thought pill, no bulk panel/direct helper action controls, no page errors, plus the field-by-field audit below |

## S8 field-by-field Flightdeck audit (mandatory on every manual and CI run)

Passing "0 errors, 0 raw `<pre>`, rounded ms" is NOT enough. `scripts/smoke-coglet/audit.mjs` (called from `uiHygiene`, so it runs after
every scenario in CI and in `--smoke`) drives the real page and expands EVERYTHING before reading it:

- every discovered rack panel (currently Memory, Build Plan, Work, Factory, Slow Prompt, Coglets & Bus), Vitals, every chat filter including fleet scope,
  and every `<details>` accordion, recursively (lazily built nested ones too);
- every coglet inspector row (each topology node, incl. `/code`, `/data`, `Grants`, p50/p95, last error, `All fields`), every Bus filter pill and bus hop,
  every Factory task node, every Build Plan part, and the top-bar popovers including Settings (model table and pickers);
- it then reads visible text, `<dt>: <dd>` label/value pairs, `title`/`aria-label` attributes and `<select>` options.

S8 FAILS if any rendered line matches (case-insensitive where sensible): `unknown`, `available: false`, `not observed`, `non-v4`, `refs/heads/speaker`,
`AIDE v4`, `-> AIDE`, `Historical configured store`, or an unrounded decimal latency (`12.5ms`). Fix the Flightdeck so an absent field is omitted
(or shown as `—`) and legacy wording is gone; do NOT loosen the regexes. `ALLOWLIST` in `audit.mjs` is only for verbatim third-party prose
(catalog/planner prompt text). Each entry needs a reason and covers only occurrences inside the matching phrase.
`scripts/smoke-coglet/audit.test.mjs` holds one mutant per forbidden value;
adding a forbidden value means adding its mutant. In a manual dogfood session, also open each panel/coglet yourself and read every label/value
once: a field that is blank or placeholder here is a bug even if the regexes miss it, so extend `FORBIDDEN`.

Deferred (follow-up cards, need the live world for gaze/dig/stop timing): s3-multi-build, s4-modify-structure, s5-clear-area, s6-stop-recovery, s7-memory-recall.

## Permanent live-session regression gates

Required invariant: every live-dogfood bug gets an automated failing-before/fixed-after check; do not waive gates for empty fixtures or hidden UI. The smoke entrypoint runs these via S2 and the cross-cutting S8 gate.

- S8 opens Standing Policy L1, a previously collapsed Skills row and a coglet inspector disclosure; after >=3.1 seconds and >=2 real SSE events all remain open and the inspector remains selected.
- Expand every panel, nested disclosure, memory tab and coglet inspector. Reject raw `{"instruction":` wrappers, visible `<pre>` dumps, `unknown`, `available: false`, `not observed`, `AIDE v4` and legacy `Paper` labels. Copy JSON remains an explicit button, never an inline dump.
- Removed chrome stays absent from the DOM, not merely hidden: Solo, Expand All, Minimize All, Follow, Come Here, Sync Inv, Build Plan Orbit, Y slider, and +/- buttons. Canvas drag/wheel/pinch and reset remain functional.
- S2 observes real build receipts and world cells, then requires >=1 memory/world build and the same build displayed in Memory / World & Builds; `0 builds` must not survive a completed build.
- Work / Slow Loop / Goal retains the quantified, multi-part owner request (5x5, stone brick, oak floor, no roof); confirmation-only text such as `Yes, that's what I meant.` is never a goal. Quantified multi-build checks must observe all requested structures, not just a completion reply.
- A transient coglet error renders a red error status indicator; a later successful call recovers health without hiding the diagnostic history.
- Each inspector has one compact horizontal summary (status/name/calls/errors/p95/last ms/Copy JSON), two inline SVG sparklines, and one initially collapsed Recent messages disclosure containing Inbox/Outbox. SSE updates preserve the user's disclosure state.

Suggested mechanism: `node --test scripts/smoke-coglet/*.test.mjs` exercises bad-value mutants; `node scripts/smoke-coglet-demo.mjs --scenario s0-boot,s1-follow,s2-build-house,s8-ui-hygiene` runs deterministic Playwright + native integration. CI must run both, including inspector browser checks.

## Build Quality Library (30 builds, 5 tiers)

`evals/build-quality/catalog/` holds a deterministic 30-entry build & composition benchmark: tier 1 small objects
(`park-bench`, `street-lamp`, `well`, `campfire-seating`, `gazebo-mini`, `oak-tree-custom`), tier 2 sculptures & landmarks
(`stone-fountain`, `christmas-tree`, `stone-archway`, `windmill-tower`, `clock-tower`, `pixel-statue-creeper`), tier 3 medium
buildings (`starter-cottage`, `furnished-cabin`, `blacksmith-forge`, `greenhouse`, `boathouse-dock`, `watchtower`), tier 4 large
buildings & venues (`barn-and-silo`, `library-hall`, `two-story-villa`, `suspension-bridge`, `amphitheater`, `lighthouse`) and
tier 5 multi-object compositions (`town-square`, `large-park`, `mountain-retreat-center`, `homestead-farmstead`, `harbor-market`,
`connected-twin-houses`). Each entry has `prompt`, `expectedBounds`, `materials`, `hardChecks` (+ `components` for compositions)
and an offline reference blueprint validated by `checkCatalogCapture(capture, entry)` (`npm --prefix evals test`, zero network).

List or check the offline reference builds from the repository root.

    node evals/build-quality/catalog/run.mjs --list
    node evals/build-quality/catalog/run.mjs --case lighthouse
    node evals/build-quality/catalog/run.mjs --tier 5 --json

Preview the exact inventory the owned Paper harness will use.

    node evals/build-quality/run.mjs --plan --case lighthouse
    node evals/build-quality/run.mjs --plan --tier 5

With operator-owned live ports configured, replace `--plan` with
`--live --config ./local-build-quality-ports.mjs`. The harness sends the catalog
request over owner chat and applies `checkCatalogCapture(capture, entry)` to the
observed world. See the [build-quality harness guide](../../../evals/build-quality/README.md)
for the configuration contract. Regenerate reference thresholds deliberately with
`node evals/build-quality/catalog/generate-specs.mjs`.

Pitfalls: the Fast guest has a 50 ms wall limit, so a cold first `--init` can fail with `DeadlineExceeded`; `bootMock` retries on a fresh state dir.
Run `node --test scripts/smoke-coglet/*.test.mjs` for the smoke harness regression tests, including the Chromium test
that seeds hidden fields in the real Flightdeck page.
