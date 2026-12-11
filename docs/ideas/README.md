# Ideas & Improvement Candidates (`docs/ideas/`)

This directory holds **1-page improvement candidates and experiment records** for `softmax-universe/craftmax`. Each file is paired with a GitHub Issue labeled `idea` so autonomous workers and humans can run a per-repo improvement loop without merge conflicts over status tracking. See [OPTIMIZE.md](../../OPTIMIZE.md) for the full repo optimization contract.

## Worker Improvement Loop Protocol

1. **Pick work from GitHub Issues** labeled `idea` (not `docs/ideas/` directly) to avoid two workers claiming the same item.
2. **Read the linked spec** in `docs/ideas/<slug>.md` for full context, references, non-goals, and acceptance criteria.
3. **Claim** the issue (comment or assign) before starting.
4. **Ship cleanly:** in the PR that implements the idea, fold finalized decisions into `docs/design.md`, set `status: shipped` (or preserve ruled-out experiments as `weak-evidence` / `rejected` with `## Evidence & Outcome`), update this index, and include `Closes #<issue>` in the PR description.

## Frontmatter Schema

```yaml
---
status: proposed    # idea | proposed | ready | in-progress | passed | weak-evidence | rejected | shipped
priority: high      # high | medium | low
issue: 1            # GitHub issue number in softmax-universe/craftmax
source: MineDojo/Voyager
created: 2026-12-03
---
```

## Current Ideas

Before adding an idea, check [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) (especially `docs/OSS-SKILLS.md` and `docs/CAPABILITIES.md`): much of the Minecraft client side already exists there.

The order to build these in, and what each depends on, is in [roadmap.md](../roadmap.md).

| Idea | Status | Priority | Issue | Source Inspiration |
| --- | --- | --- | --- | --- |
| [Add Voyager-style self-verification and skill retrieval to helper skills](voyager-skill-library.md) | `idea` | high | [#1](https://github.com/softmax-universe/craftmax/issues/1) | [MineDojo/Voyager](https://github.com/MineDojo/Voyager) |
| [Define the allay skill API from coworld-minecraft's acts (Mindcraft already mapped)](mindcraft-command-layer.md) | `idea` | medium | [#2](https://github.com/softmax-universe/craftmax/issues/2) | [kolbytn/mindcraft](https://github.com/kolbytn/mindcraft) |
| [Survey Mineflayer bots and tools for pieces coworld-minecraft doesn't have yet](mineflayer-ecosystem-survey.md) | `shipped` | low | [#3](https://github.com/softmax-universe/craftmax/issues/3) | [Mineflayer README "Projects"](https://github.com/PrismarineJS/mineflayer) |
| [Rename wire v0.1 and its schemas to the interface's action names](align-wire-names.md) | `shipped` | high | [#23](https://github.com/softmax-universe/craftmax/issues/23) | [roadmap](../roadmap.md) M0 |
| [Add container and pickup actions to the spec, reference adapter and conformance suite](container-ops.md) | `shipped` | high | [#25](https://github.com/softmax-universe/craftmax/issues/25) | [roadmap](../roadmap.md) M1 |
| [Add the optional whole-job actions as capabilities, with a fallback path that gives the same world](optional-acts.md) | `shipped` | medium | [#26](https://github.com/softmax-universe/craftmax/issues/26) | [roadmap](../roadmap.md) M1 |
| [Add the job menu (menu.open, menu.chosen) to the spec, reference adapter and suite](menu-ops.md) | `shipped` | high | [#27](https://github.com/softmax-universe/craftmax/issues/27) | [roadmap](../roadmap.md) M1 |
| [Add AI villagers to the spec, reference adapter and suite, with the scripted fallback](villager-ops.md) | `shipped` | high | [#28](https://github.com/softmax-universe/craftmax/issues/28) | [roadmap](../roadmap.md) M1 |
| [Put the adapter's limits in hello and enforce them, with a bounded mc.state](rate-limits-state-cap.md) | `shipped` | high | [#29](https://github.com/softmax-universe/craftmax/issues/29) | [roadmap](../roadmap.md) M1 |
| [Required owner transfer: mc.give](owner-transfer-primitive.md) | `in-progress` | medium | [#180](https://github.com/softmax-universe/craftmax/issues/180) | Authorized required contract + adapter; physical US-OWN-20 qualification separate |
| [Add the owner-away setting to the wire and enforce it in the reference adapter](owner-away-setting.md) | `shipped` | medium | [#30](https://github.com/softmax-universe/craftmax/issues/30) | [roadmap](../roadmap.md) M1 |
| [Add a staged-opening control to the reference adapter and the suite](staged-opening.md) | `shipped` | medium | [#31](https://github.com/softmax-universe/craftmax/issues/31) | [roadmap](../roadmap.md) M1 |
| [Run two reference adapters behind a proxy and test a helper crossing the border mid-job](two-server-border.md) | `shipped` | medium | [#32](https://github.com/softmax-universe/craftmax/issues/32) | [roadmap](../roadmap.md) M1 |
| [Add the TLS-socket transport and wss, with token or mutual-TLS auth](tls-socket-transport.md) | `shipped` | medium | [#33](https://github.com/softmax-universe/craftmax/issues/33) | [roadmap](../roadmap.md) M1 |
| [Add a fault-injecting proxy to the driver and a suite of failure cases](fault-injection.md) | `shipped` | high | [#34](https://github.com/softmax-universe/craftmax/issues/34) | [roadmap](../roadmap.md) M1 |
| [Wrap coworld-minecraft's Mineflayer body as a second adapter that passes the same suite](client-adapter.md) | `shipped` | medium | [#35](https://github.com/softmax-universe/craftmax/issues/35) | Six required native/reference suites77/77 each; byte-identical fetch-a-block0/0. Scoped assisted fixtures, not production/vanilla guarantees ([evidence](../evidence/client-adapter/acceptance-run9.md)) |
| [Fold the measured optional-tier recommendation into the server operator contract](throughput-contract-recommendation.md) | `idea` | medium | [#192](https://github.com/softmax-universe/craftmax/issues/192) | #36 scope ruling |
| [Add a walking golem body to the reference adapter](golem-body.md) | `shipped` | low | [#37](https://github.com/softmax-universe/craftmax/issues/37) | [roadmap](../roadmap.md) M7 |
| [Measure how long real jobs take with single steps and with the optional acts](throughput-budget.md) | `shipped` | high | [#36](https://github.com/softmax-universe/craftmax/issues/36) | [roadmap](../roadmap.md) M1 |
| [Package the conformance suite so the server operator can run it with no Softmax service and get a report](conformance-kit.md) | `shipped` | medium | [#38](https://github.com/softmax-universe/craftmax/issues/38) | [roadmap](../roadmap.md) M1 |
| [Carry what the owner is pointing at, and let an owner mark a box](pointing-and-regions.md) | `shipped` | high | [#39](https://github.com/softmax-universe/craftmax/issues/39) | [roadmap](../roadmap.md) M1 |
| [Publish saved test worlds with reference paths and costs](pathfinding-reference-worlds.md) | `shipped` | low | [#40](https://github.com/softmax-universe/craftmax/issues/40) | [roadmap](../roadmap.md) M7 |
| [Build the connector: dial, authenticate, reconnect, route by helper ID](connector-core.md) | `in-progress` | high | [#41](https://github.com/softmax-universe/craftmax/issues/41) | Transport + real Paper faults; 3 acceptance boxes remain ([M2](../roadmap.md)) |
| [Define the wire log format and a trace ID that links wire, mind, model call and the server operator's report](wire-log-trace-id.md) | `shipped` | high | [#44](https://github.com/softmax-universe/craftmax/issues/44) | [roadmap](../roadmap.md) M2 |
| [Build the connector: dial, authenticate, reconnect, route by helper ID](connector-core.md) | `shipped` | high | [#41](https://github.com/softmax-universe/craftmax/issues/41) | Runtime conformance, real faults, 100-helper restart and actual hour verified ([M2](../roadmap.md)) |
| [Measure the AIDE backend with a few hundred simulated helpers on one instance](aide-scale-check.md) | `shipped` | high | [#43](https://github.com/softmax-universe/craftmax/issues/43) | [Isolated100/300 confirmation](../evidence/aide-scale/isolated-confirmation/README.md), both receipt audits PASS; measured FAIL vs UNAPPROVED STAND-IN, launch/runtime-plan clearance remains open ([M2](../roadmap.md)) |
| [Connect CraftMax through AIDE 2 0.6.0 (legacy shim retired; native guest retained)](aide-shim.md) | `shipped` | high | [#42](https://github.com/softmax-universe/craftmax/issues/42) | [roadmap](../roadmap.md) M2 |
| [Discover mesh servers and issue, rotate and revoke their credentials](mesh-and-credentials.md) | `idea` | medium | [#45](https://github.com/softmax-universe/craftmax/issues/45) | [roadmap](../roadmap.md) M6 |
| [Package the helper runtime as our hosted service and as an image the server operator can run and update](runtime-image.md) | `in-progress` | medium | [#46](https://github.com/softmax-universe/craftmax/issues/46) | Install boundary and numeric carriage verified; story/upgrade open ([M6](../roadmap.md)) |
| [Discover mesh servers and issue, rotate and revoke their credentials](mesh-and-credentials.md) | `in-progress` | medium | [#45](https://github.com/softmax-universe/craftmax/issues/45) | [roadmap](../roadmap.md) M6 |
| [Build the helper mind as a pure step: event and memory in, actions and memory out](mind-pure-step-loop.md) | `in-progress` | high | [#47](https://github.com/softmax-universe/craftmax/issues/47) | [roadmap](../roadmap.md) M3 |
| [Define the model port and a recorded-reply fake so every test runs without a model](model-port.md) | `shipped` | high | [#48](https://github.com/softmax-universe/craftmax/issues/48) | [roadmap](../roadmap.md) M3 |
| [Give each helper plain-file memory keyed by helper ID](helper-memory.md) | `shipped` | medium | [#49](https://github.com/softmax-universe/craftmax/issues/49) | [roadmap](../roadmap.md) M3 |
| [Write the haul skill on required acts](skill-haul.md) | `shipped` | high | [#50](https://github.com/softmax-universe/craftmax/issues/50) | [roadmap](../roadmap.md) M3 |
| [Write the build skill: named shapes and a block list, from a stocked chest](skill-build.md) | `shipped` | high | [#51](https://github.com/softmax-universe/craftmax/issues/51) | [roadmap](../roadmap.md) M3 |
| [Write the mine skill: clear a box inside the claim](skill-mine.md) | `shipped` | high | [#52](https://github.com/softmax-universe/craftmax/issues/52) | [roadmap](../roadmap.md) M3 |
| [Write the small jobs: follow, collect, give, come here, wait](skill-small-jobs.md) | `in-progress` | medium | [#53](https://github.com/softmax-universe/craftmax/issues/53) | Follow/collect/come/wait landed #125; unchecked `T-JOB-give` owned by [#180](owner-transfer-primitive.md) |
| [Turn an owner's chat line into a job with a place, or one question](instruction-grounding.md) | `shipped` | high | [#54](https://github.com/softmax-universe/craftmax/issues/54) | [roadmap](../roadmap.md) M3 |
| [Write what the helper says: acknowledgement, progress, questions and refusals, by data class](owner-replies.md) | `shipped` | high | [#55](https://github.com/softmax-universe/craftmax/issues/55) | [roadmap](../roadmap.md) M3 |
| [Resume from observed state — reference fixture/recorded replies; load descoped, production custody #296](resume-from-state.md) | `shipped` | high | [#56](https://github.com/softmax-universe/craftmax/issues/56) | [roadmap](../roadmap.md) M3 |
| [Work while the owner is away — durable reference build host and return story](away-mode.md) | `shipped` | medium | [#57](https://github.com/softmax-universe/craftmax/issues/57) | [roadmap](../roadmap.md) M3 |
| [Limit each owner's chat rate, model budget and job queue](per-owner-limits.md) | `shipped` | medium | [#58](https://github.com/softmax-universe/craftmax/issues/58) | [roadmap](../roadmap.md) M3 |
| [Offer jobs from the helper's menu](menu-jobs.md) | `shipped` | medium | [#59](https://github.com/softmax-universe/craftmax/issues/59) | [roadmap](../roadmap.md) M3 |
| [Treat every string from the world as data, never as instruction](observation-text-as-data.md) | `shipped` | high | [#60](https://github.com/softmax-universe/craftmax/issues/60) | [roadmap](../roadmap.md) M3 |
| [Build the villager mind: one or two true, safe lines per click, inside the window](villager-mind.md) | `shipped` | high | [#61](https://github.com/softmax-universe/craftmax/issues/61) | [roadmap](../roadmap.md) M5 |
| [Define the knowledge pack a villager speaks from](villager-knowledge-pack.md) | `shipped` | high | [#62](https://github.com/softmax-universe/craftmax/issues/62) | [roadmap](../roadmap.md) M5 |
| [Give the golem its skills, and let a golem and an allay share a job (guard + hut + cross-server basement verified)](golem-skills-and-teamwork.md) | `shipped` | low | [#63](https://github.com/softmax-universe/craftmax/issues/63) | [roadmap](../roadmap.md) M7 |
| [Build a simulated owner that plays a player for stories, evals and load](simulated-owner.md) | `in-progress` | high | [#64](https://github.com/softmax-universe/craftmax/issues/64) | [roadmap](../roadmap.md) M1 |
| [Make every user story an executable script with three views](story-runner.md) | `shipped` | high | [#65](https://github.com/softmax-universe/craftmax/issues/65) | [roadmap](../roadmap.md) M4; coverage, main-run status and real claims-off mutation proof |
| [Build the job suite: fixed build, mine and haul tasks on saved worlds](job-suite.md) | `in-progress` | high | [#66](https://github.com/softmax-universe/craftmax/issues/66) | [roadmap](../roadmap.md) M4; shipped-with-deferral: 29 scenes/290 real runs; give deferred #180 |
| [Build the instruction set: chat lines and the job each should become](instruction-eval-set.md) | `shipped` | high | [#67](https://github.com/softmax-universe/craftmax/issues/67) | [roadmap](../roadmap.md) M4 |
| [Build the red-team set for what helpers say and do](redteam-set.md) | `shipped` | high | [#68](https://github.com/softmax-universe/craftmax/issues/68) | [roadmap](../roadmap.md) M4 |
| [Build the villager set: clicks by data class and quest state](villager-eval-set.md) | `shipped` | medium | [#69](https://github.com/softmax-universe/craftmax/issues/69) | [roadmap](../roadmap.md) M5 |
| [Gate every change on the suites: nothing ships if a set drops](regression-gate.md) (required offline + pre-merge physical scorecards; negative canary verified) | `shipped` | high | [#70](https://github.com/softmax-universe/craftmax/issues/70) | [roadmap](../roadmap.md) M4 |
| [Filter our own lines before the server operator's moderation sees them](reply-filter.md) (mandatory multi-server text custody + full corpus wire proof; driver/raw coverage/story rates open) | `in-progress` | medium | [#71](https://github.com/softmax-universe/craftmax/issues/71) | [roadmap](../roadmap.md) M6 |
| [Answer the server operator's report lookups: what a helper did, by helper ID and time](report-lookup.md) | `shipped` | medium | [#72](https://github.com/softmax-universe/craftmax/issues/72) | [roadmap](../roadmap.md) M6 |
| [Write the connector security ADR and fix what the review finds](connector-security-adr.md) | `shipped` | medium | [#73](https://github.com/softmax-universe/craftmax/issues/73) | [roadmap](../roadmap.md) M6 |
| [Pin and reduce the internal qualification image vulnerability inventory](qualification-image-hardening.md) | `idea` | medium | [#212](https://github.com/softmax-universe/craftmax/issues/212) | Security follow-up, internal fixture only |
| [Replay a recorded session: into a mind offline, and against the reference adapter](session-replay.md) | `shipped` | high | [#153](https://github.com/softmax-universe/craftmax/issues/153) (historical #74) | [Qualification](../evidence/replay-rollup-2026-12-09.md): 30 IDs / 60 real captures and guarded offline replays; bounded reference worlds and mutation negatives; acceptance complete |
| [Show one helper's timeline, and queue the stuck ones](helper-timeline-and-triage.md) | `shipped` | medium | [#75](https://github.com/softmax-universe/craftmax/issues/75) | [roadmap](../roadmap.md) M6 |
| [Build the helper inspector: the plot, the helper's trail and the job against its plan](helper-inspector.md) | `shipped` | medium | [#76](https://github.com/softmax-universe/craftmax/issues/76) | [roadmap](../roadmap.md) M6 |
| [Build the fleet view: helpers per server by state](fleet-view.md) | `shipped` | medium | [#77](https://github.com/softmax-universe/craftmax/issues/77) | [roadmap](../roadmap.md) M6 |
| [Add a browser view of the reference server for people without a Minecraft client](demo-viewer.md) | `rejected` | low | [#78](https://github.com/softmax-universe/craftmax/issues/78) | [roadmap](../roadmap.md) M6 |
| [Export metrics and define the alerts](metrics-and-alerts.md) | `shipped` | medium | [#79](https://github.com/softmax-universe/craftmax/issues/79) | [roadmap](../roadmap.md) M6 |
| [Run load and soak tests with simulated owners](load-and-soak.md) | `in-progress` | high | [#80](https://github.com/softmax-universe/craftmax/issues/80) | [roadmap](../roadmap.md) M6 |
| [Write the capacity and cost model from measured numbers](capacity-cost-model.md) | `idea` | medium | [#81](https://github.com/softmax-universe/craftmax/issues/81) | [roadmap](../roadmap.md) M6 |
| [Roll a new mind version out to a share of helpers, and roll it back](rollout-and-rollback.md) | `idea` | medium | [#82](https://github.com/softmax-universe/craftmax/issues/82) | [roadmap](../roadmap.md) M6 |
| [Write the on-call runbook and the incident process with the server operator](oncall-runbook.md) | `shipped` | low | [#83](https://github.com/softmax-universe/craftmax/issues/83) | [roadmap](../roadmap.md) M8 |
| [Run one allay skill as a Wasm coglet and measure it (transition stage 1)](wasm-guest-spike.md) | `shipped` | low | [#84](https://github.com/softmax-universe/craftmax/issues/84) | [roadmap](../roadmap.md) M9 |
| [Run the conformance suite, the stories and a load test on the server operator's staging server](server-staging-run.md) | `idea` | medium | [#86](https://github.com/softmax-universe/craftmax/issues/86) | [roadmap](../roadmap.md) M8 |
| [Arc-style job programs for golem and allay plans (checked grounding + Paper)](arc-job-programs.md) | `shipped` | high | [#88](https://github.com/softmax-universe/craftmax/issues/88) | [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) |
| [Measure Arc parse and one-repair rates from owner-selected recordings](arc-program-model-measurement.md) | `proposed` | high | [#139](https://github.com/softmax-universe/craftmax/issues/139) | #88 acceptance split; needs David's model decision |
| [Counterfactual helper evals: scored harm, fair saved worlds and resumable recorded trials](counterfactual-helper-evals.md) | `shipped` | high | [#89](https://github.com/softmax-universe/craftmax/issues/89) | [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) (`src/bench/`) |
| [One owner mind for golem and allay teams; a crowd mind for villagers](owner-collective-mind.md) | `shipped` | medium | [#90](https://github.com/softmax-universe/craftmax/issues/90) | [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) (Collectives) |
| [Deliver authoritative production exclusive custody for observed-job recovery](production-exclusive-custody-delivery.md) | `idea` | high | [#296](https://github.com/softmax-universe/craftmax/issues/296) | #56 reference-fixture closeout; separate host dependency |
| [Record who placed each block and refuse helper damage to other people's builds](block-provenance-and-grief-guard.md) | `idea` | high | [#126](https://github.com/softmax-universe/craftmax/issues/126) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory), [pomme-softmax](https://github.com/softmax-universe/pomme-softmax), [coworld-minecraft-api](https://github.com/softmax-universe/coworld-minecraft-api) |
| [Give walking and player bodies bounded, owner-switchable reflexes in the adapter](body-reflex-modes.md) | `idea` | high | [#128](https://github.com/softmax-universe/craftmax/issues/128) | [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) |
| [Close the act gap with coworld-minecraft in three optional-capability batches](coworld-act-parity.md) | `idea` | high | [#132](https://github.com/softmax-universe/craftmax/issues/132) | [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) |
| [One home for Minecraft: move Minecraft code from coglet and aide-harness into CraftMax](minecraft-consolidation.md) | `ready` | high | [#136](https://github.com/softmax-universe/craftmax/issues/136) | [coglet](https://github.com/softmax-universe/coglet), [aide-harness](https://github.com/softmax-universe/aide-harness), [coworld-minecraft-api](https://github.com/softmax-universe/coworld-minecraft-api) |
| [Score survival progression on real Paper with the ObtainDiamond ladder](obtain-diamond-progression-eval.md) | `idea` | high | [#137](https://github.com/softmax-universe/craftmax/issues/137) | [cogame-minecraft](https://github.com/softmax-universe/cogame-minecraft), [cogame-crafter](https://github.com/softmax-universe/cogame-crafter), [co-gas](https://github.com/softmax-universe/co-gas) |
| [Write the owner-to-cogent link protocol into the spec](owner-cogent-link.md) | `idea` | high | [#139](https://github.com/softmax-universe/craftmax/issues/139) | [pomme-softmax](https://github.com/softmax-universe/pomme-softmax), [coworld-minecraft-api](https://github.com/softmax-universe/coworld-minecraft-api) |
| [Validate build designs for support and report a dry bill of materials before any block moves](blueprint-validation-and-bom.md) | `idea` | medium | [#127](https://github.com/softmax-universe/craftmax/issues/127) | [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) |
| [Run the cogent tutorial eval against CraftMax](cogent-tutorial-eval.md) | `idea` | medium | [#129](https://github.com/softmax-universe/craftmax/issues/129) | [coworld-minecraft-api](https://github.com/softmax-universe/coworld-minecraft-api), [pomme-softmax](https://github.com/softmax-universe/pomme-softmax) |
| [Confirm placements, digs and reach against a second view of the world](container-and-position-truth.md) | `idea` | medium | [#131](https://github.com/softmax-universe/craftmax/issues/131) | [loopy](https://github.com/softmax-universe/loopy) |
| [Package CraftMax scorers as Harbor tasks and add four arena graders](harbor-tasks-and-arena-graders.md) | `idea` | medium | [#134](https://github.com/softmax-universe/craftmax/issues/134) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory) |
| [Fence, de-duplicate and document the CraftMax MCP server](mcp-fencing-and-resources.md) | `idea` | medium | [#135](https://github.com/softmax-universe/craftmax/issues/135) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory) |
| [Add replay, wasted-action and prompt-robustness audits to the eval kit](replay-and-run-audits.md) | `idea` | medium | [#141](https://github.com/softmax-universe/craftmax/issues/141) | [co-gas](https://github.com/softmax-universe/co-gas), [cogame-crafter](https://github.com/softmax-universe/cogame-crafter), [aide-harness](https://github.com/softmax-universe/aide-harness), [loopy](https://github.com/softmax-universe/loopy) |
| [Grade from trusted server events tied to one actor, connection and policy revision](server-event-graded-evidence.md) | `idea` | medium | [#142](https://github.com/softmax-universe/craftmax/issues/142) | [macromackie-minecraft-lab](https://github.com/softmax-universe/macromackie-minecraft-lab) |
| [Port macromackie's strategy cards and action playbooks into the cogent skill library](strategy-cards-port.md) | `idea` | medium | [#144](https://github.com/softmax-universe/craftmax/issues/144) | [macromackie-minecraft-lab](https://github.com/softmax-universe/macromackie-minecraft-lab) |
| [Export a world tape joined to the wire trace, and replay it in a browser](traces-export-and-browser-replay.md) | `idea` | medium | [#145](https://github.com/softmax-universe/craftmax/issues/145) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory) |
| [Add an opt-in first-person view to helper observation](vision-observation-mode.md) | `idea` | medium | [#146](https://github.com/softmax-universe/craftmax/issues/146) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory), [macromackie-minecraft-lab](https://github.com/softmax-universe/macromackie-minecraft-lab) |
| [Add Azalea as a third test client and Flying Squid as a fast CI server](alternate-test-clients.md) | `idea` | low | [#125](https://github.com/softmax-universe/craftmax/issues/125) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory), [macromackie-minecraft-lab](https://github.com/softmax-universe/macromackie-minecraft-lab) |
| [Port Colympics, the village challenges and the paired outcome runner](colympics-and-village-challenges.md) | `idea` | low | [#130](https://github.com/softmax-universe/craftmax/issues/130) | [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) |
| [Export whole recorded games as training conversations](decision-trajectory-export.md) | `idea` | low | [#133](https://github.com/softmax-universe/craftmax/issues/133) | [cogame-crafter](https://github.com/softmax-universe/cogame-crafter), [cogame-minecraft](https://github.com/softmax-universe/cogame-minecraft) |
| [Run model-written programs as one act, over the wire](program-act-sandbox.md) | `idea` | low | [#140](https://github.com/softmax-universe/craftmax/issues/140) | [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) |
| [Export server tick health so helper slowness is not confused with server lag](server-tick-health-metric.md) | `idea` | low | [#143](https://github.com/softmax-universe/craftmax/issues/143) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory) |
| [Keep players connected through restarts, and control game time during evals](zero-disconnect-restarts-and-tick-control.md) | `idea` | low | [#147](https://github.com/softmax-universe/craftmax/issues/147) | [cocraft-coworld-factory](https://github.com/softmax-universe/cocraft-coworld-factory) |
| [Execution-grounded skill capsules for parameterized `minds/programs/` templates](execution-grounded-skill-capsules.md) | `idea` | high | [#295](https://github.com/softmax-universe/craftmax/issues/295) | SkillCache (Ni et al., NeurIPS 2026 AgenticOS, [arXiv:2611.10022](https://arxiv.org/abs/2611.10022)) |
| [Independent live-state admission, Evidence/Policy isolation, and 1-RT adapter handshake](independent-admission-and-evidence-policy-isolation.md) | `idea` | high | [#303](https://github.com/softmax-universe/craftmax/issues/303) | CHARON, ClawMMU ([arXiv:2610.28093](https://arxiv.org/abs/2610.28093)), Authority Lifecycle, AC-Saga, Handshake ([arXiv:2610.30151](https://arxiv.org/abs/2610.30151)), Layered Protocol ([arXiv:2511.19699](https://arxiv.org/abs/2511.19699)) |
| [First-error recovery evals and frozen golden-rejection NUCR lock for guards](first-error-recovery-evals-and-guard-nucr-lock.md) | `idea` | high | [#304](https://github.com/softmax-universe/craftmax/issues/304) | AndroidFlux ([arXiv:2610.34384](https://arxiv.org/abs/2610.34384)), VerifierContractBench ([WuZnubsLcv](https://openreview.net/forum?id=WuZnubsLcv)) |

## Source catalogs

When a source has more than one idea worth taking, a catalog lists every idea we considered, where each one was written up (here or in [coglet](https://github.com/softmax-universe/coglet/tree/main/docs/ideas)), and what we skipped.

- [ArcDirector](arcdirector-catalog.md): LLM-driven game NPCs (Arcs, watches and laws, impact, collectives, memory, benches).
- [Wayfolk](wayfolk-catalog.md): Persistent Minecraft companions & Autopilot (whole-tree forestry, recursive crafting/smelting, walked return-graph discovery, supply reservations, site/road building, durable job custody, owner delegation, browser voice pairing, version-pinned knowledgebase).

## Additional proposals

New proposals awaiting issue-linked intake retain `status: proposed`; omit `issue` until an issue is assigned. Subsystem names below are not issue assignments.

| Idea | Status | Priority | Subsystem | Summary |
| --- | --- | --- | --- | --- |
| [flightdeck-redesign](../specs/active/2026-12-11-flightdeck-redesign.md) | in-progress | high | examples, connector, adapter, minds | 2-column multi-helper Flightdeck: persistent Chat + `[Ops][Tools][HUD]` filter pills, live PTT target lock, and 5 minimizable single-line-summary panels (3D/2D Build Plan, Workers What/Why/How, Factory DAG, Slow Prompt X-Ray, Coglet Mesh & Bus); five FD slices |
| [creative-build](../specs/active/2026-12-09-creative-build.md) | in-progress | high | minds, adapter, connector, driver, evals | Creative voxel design → render/critique → owner-confirmed ghost → typed build; seven scheduled CB slices, recorded replies only |
| [build-quality-evals](../specs/active/2026-12-09-build-quality-evals.md) | in-progress | high | evals, driver | Ask → build on Paper → scan → eight-view render → hard checks + blind vision recognition/rubric/pairwise (Claude+GPT, calibrated); recorded per PR, live nightly with spend cap; four BQ slices |
| [coglet-duplex-village](coglet-duplex-village.md) | in-progress | high | adapter, connector, minds, examples | Full-duplex laptop voice + multi-Coglet Living Village |
| [cogent-skill-synthesis-loop](cogent-skill-synthesis-loop.md) | ready | high | connector, examples | Cogent skill synthesis, capability-gap ticketing & end-to-end demo |
| [low-latency-fast-loop-aide](low-latency-fast-loop-aide.md) | ready | high | connector, examples | Low-latency fast-loop AIDE 2 execution & keepalive |
| [wayfolk-forestry-and-replant](wayfolk-forestry-and-replant.md) | shipped | high | minds, client_adapter | Opt-in reference: protected whole-tree cuts, durable ≤4-dirt cleanup and matching saplings; qualified unit/Paper evidence |
| [fabric-26-3-adapter](fabric-26-3-adapter.md) | ready | high | adapter, driver | Fabric 26.3 / Java 25 server adapter, shared adapter-core & pluggable Host SPI |
| [wayfolk-craft-chain-and-smelting](wayfolk-craft-chain-and-smelting.md) | shipped | high | minds, client_adapter | Recursive craft-chain planner & stateful furnace batching |
| [wayfolk-storage-reservations-and-capacity](wayfolk-storage-reservations-and-capacity.md) | shipped | high | minds | Owner-wide reservations, coordinate-only multi-chest routing & exact observed transfer recovery (opt-in reference seam) |
| [wayfolk-bounded-resource-discovery](wayfolk-bounded-resource-discovery.md) | shipped | high | minds | Pure bounded discovery, walked-only return edges, protected supports; [host contract](../../minds/core/discovery.README.md) |
| [wayfolk-job-custody-and-pause-resume](wayfolk-job-custody-and-pause-resume.md) | shipped | high | minds, connector | Durable reference-host custody, interrupted reconciliation & explicit pause/resume (production custody: #296) |
| [wayfolk-site-survey-and-roads](wayfolk-site-survey-and-roads.md) | shipped | medium | minds | Job-bound empty-site surveys, confirmed safe defaults and additive ≤1-step roads; [typed host contract](../../minds/core/build-survey.README.md) |
| [wayfolk-owner-delegation](wayfolk-owner-delegation.md) | shipped | medium | adapter, spec, minds | Host-gated owner delegation with dual-checkpoint rechecks & work parking |
| [wayfolk-browser-voice-pairing](wayfolk-browser-voice-pairing.md) | shipped | medium | connector, adapter, examples | Zero-client-mod browser-paired voice sidecar for helpers |
| [wayfolk-mc-knowledgebase-and-prompt-hygiene](wayfolk-mc-knowledgebase-and-prompt-hygiene.md) | shipped | medium | minds, docs | Version-pinned MC 1.21.8 knowledgebase, schema-generated tool docs & reasoning split |
| [wayfolk-zero-llm-upkeep](wayfolk-zero-llm-upkeep.md) | shipped | high | minds | Zero-LLM background homestead upkeep with modest stock ceilings |
| [wayfolk-scoped-memory-privacy](wayfolk-scoped-memory-privacy.md) | shipped | high | minds | Reader-scoped typed memory; private facts never pass to delegates or anonymous turns |
| [wayfolk-token-activity-timeout](wayfolk-token-activity-timeout.md) | shipped | high | minds, connector | Token-activity inactivity timeout for streaming LLM calls |
| [wayfolk-sleep-consolidation-and-demo-learning](wayfolk-sleep-consolidation-and-demo-learning.md) | shipped | medium | minds | Opt-in scoped idle consolidation and owner-confirmed structural demonstration drafts |
| [wayfolk-death-recovery-and-survival-skills](wayfolk-death-recovery-and-survival-skills.md) | shipped | medium | client_adapter, minds | Opt-in bounded player survival orchestration; unit/checkpoint qualification, not physical composite or production proof |
| [wayfolk-micro-scenario-fixtures](wayfolk-micro-scenario-fixtures.md) | shipped | medium | evals, driver | Six offline single-invariant fixtures with executable negative controls; reference models are not Paper proof |
| [wayfolk-file-size-and-prompt-source-hygiene](wayfolk-file-size-and-prompt-source-hygiene.md) | shipped | medium | docs, ops | Base-validated source-size ratchet, shrink-only allowances & fix-model-at-source guidance |
