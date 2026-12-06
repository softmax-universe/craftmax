---
kind: catalog
status: idea
priority: medium
issues: [88, 89, 90]
source: danielsig/ArcDirector@fb97490
created: 2026-12-04
---

# ArcDirector: what we're taking, and where it went

Reference material: [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) (MIT, TypeScript, Daniel Sigurdsson), read at commit [`fb97490`](https://github.com/danielsig/ArcDirector/tree/fb974903bc79e055389d2f460044204aef4cbd6a) (v0.7.0, 2026-11-24). The library's own docs: [`arc-director/README.md`](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md).

ArcDirector runs game NPCs on local LLMs: **perceive** (describe the scene), **plan** (the model writes an *Arc*, a short program over the game's verbs) and **act** (the game runs the Arc and reports how each step went). Watches and laws run locally every tick, and a System One model makes split-second choices, so the LLM is called only when there is something to decide.

We take **ideas, not code**. Its runner keeps promises open across ticks and doesn't save the running program, which breaks the coglet contract (a pure, replayable step with all state in `/data`). Anything we build is written against our own protocols.

## Every idea we considered

Product-neutral ideas are written up in [softmax-universe/coglet](https://github.com/softmax-universe/coglet/tree/main/docs/ideas). Minecraft-specific ideas are written up here.

| # | ArcDirector idea | Where it is written up | Verdict |
| --- | --- | --- | --- |
| 1 | **Arcs**: the model writes a program, not an action. `&&` / `\|\|` / `;` joins, `if` / `else`, `when`, `loop`, `let`, `choose`, with `fail.reason` passed on to the next think. Arc text is parsed forgivingly, and repair turns leave the bad reply out. ([Arcs](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#arcs)) | coglet [`arc-plan-programs.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/arc-plan-programs.md); here [`arc-job-programs.md`](arc-job-programs.md) | Take |
| 2 | **Impact-gated preemption**: each verb has a 0–1 impact. What's left of a program scores 1 − ∏(1 − cᵢ), and a rethink may only replace it below a threshold. ([Impact](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#impact)) | Same two docs | Take |
| 3 | **Goals finished only by a world check**: a goal with an `until` can't be closed by the model; `finish_goal` fails. ([Reaching a goal](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#reaching-a-goal)) | Same two docs | Take |
| 4 | **Watches**: standing conditions that score when a mind should think. **Pinned** watches come from the host and the model can't edit them. ([Watches](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#watches)) | coglet [`watches-and-pinned-laws.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/watches-and-pinned-laws.md) | Take |
| 5 | **Laws**: standing reactions with no LLM call (`law`, `when`, with `times`, `rearm`, `until`). Pinned laws come from the host. Laws are shown to the model as sentences so it doesn't copy them back into its program. ([Collectives → Laws](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#collectives), [`src/arc/laws.ts`](https://github.com/danielsig/ArcDirector/blob/master/arc-director/src/arc/laws.ts)) | Same coglet doc; server rules as pinned laws in [`arc-job-programs.md`](arc-job-programs.md) | Take |
| 6 | **Host contract and conformance corpus**: [`src/host.ts`](https://github.com/danielsig/ArcDirector/blob/master/arc-director/src/host.ts) lays out the contract in the order a port implements it. [`src/conformance/*.json`](https://github.com/danielsig/ArcDirector/tree/master/arc-director/src/conformance) fixtures give an arc, the verbs that fail, the verbs that ran and the final status. | coglet [`arc-plan-programs.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/arc-plan-programs.md) | Take the format |
| 7 | **Bench design**: each case ends success, neutral or harmful, with harm measured against the same scene with the character doing nothing. Every case has a solution and a naive move. Tests prove baselines (idle, attack-nearest, alone, naive) lose, and decision cases are asked with the choices in both orders and scored by the worse pick. ([`src/bench/`](https://github.com/danielsig/ArcDirector/tree/master/arc-director/src/bench)) | Here [`counterfactual-helper-evals.md`](counterfactual-helper-evals.md) | Take |
| 8 | **Model trial harness**: [`scripts/trial.mjs`](https://github.com/danielsig/ArcDirector/blob/master/scripts/trial.mjs) runs real thinks by model × prompt variant × reply format. It saves every reply, can resume a run and puts the results in a table. | Same evals doc | Take the shape |
| 9 | **Think queue**: score is watch score × a recency factor. There are model slots (`maxParallel`) and waves (`batchWait`), so a new prefill doesn't stall decoding for the rest. ([Think queue](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#think-queue-details)) | coglet [`think-scheduling-and-prefix-cache.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/think-scheduling-and-prefix-cache.md) | Take |
| 10 | **Stable prompt prefix**: what lasts goes in the system message, what changes in the user message, with one fixed reply schema for every mind. A `compact` prompt is used for models trained on the library's own prompts. ([Prompt prefix](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#prompt-prefix)) | Same coglet doc | Take |
| 11 | **System One `choose`**: the LLM writes labelled options and a decision model (Jev, about 50 ms) picks one at runtime. LLMs stand in as System One at 100–200 ms, and System One always decodes greedily. ([`src/inference/system-one.ts`](https://github.com/danielsig/ArcDirector/blob/master/arc-director/src/inference/system-one.ts)) | Added to coglet [`typed-decisions-system-one.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/typed-decisions-system-one.md) (#349) | Take |
| 12 | **Collectives**: one mind commands many bodies with `command(who, arc)` and groups by tag. Its prompt shows each unit's running program as a file with `// ← now` markers. ([Collectives](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#collectives)) | Here [`owner-collective-mind.md`](owner-collective-mind.md) | Take for golem + allay teams |
| 13 | **`withOwnMind`**: one character in a crowd gets its own mind while a player addresses it, then hands back to the crowd mind. | Same doc | Try for villagers |
| 14 | **Memory**: one pool with `knownBy` / `writer`, each memory read from its reader's point of view. Power-law forgetting (FSRS-style) is strengthened by use, recall is weighted, memories can surface unbidden, and sight remembers each thing's last-seen state and reports the change once. ([Memory](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#memory)) | coglet [`memory-recall-and-forgetting.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/memory-recall-and-forgetting.md) | Take the ranking and decay |
| 15 | **Refusal with a reason**: every verb ends in game code, and a refusal ("Mira won't take less than 5 gold") reaches the next think. | Already our model (the server operator's adapter is the rule boundary). `result.code` + evidence feed the next plan in [`arc-job-programs.md`](arc-job-programs.md) | Already have; keep |
| 16 | **Think-loop hygiene**: identical repeated tool calls are refused, `recall` says when it finds nothing, the thinking budget is shared across a whole think, and a reply stuck in a loop is stopped. | coglet [`arc-plan-programs.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/arc-plan-programs.md) (slow-path notes) | Take |
| 17 | **Agent dev tools**: [`mcp/`](https://github.com/danielsig/ArcDirector/tree/master/mcp) and [`control/`](https://github.com/danielsig/ArcDirector/tree/master/control) let an agent list characters, run a verb, force a think, save, load, scrub and teleport. `read_ai_log` filters every prompt, tool call, reply and pick. | coglet [`agent-dev-control-and-ai-log.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/agent-dev-control-and-ai-log.md); debugging row in [launch.md](../launch.md) | Take |
| 18 | **Models trained on its own prompts** (Skaldic Gemma 4 E4B, Laya decision model) | Noted only: the same path as distilling helper prompts later | Watch |

## What we skip

- **Kindling, the Vue + Three.js demo game, and in-browser models (wllama, `gpuMemory`)**: CraftMax runs on servers.
- **Per-observer names** ("FigureA" until introduced) and **stealing**: RPG features that helpers don't need.
- **RTS, RPG and MOBA verb sets and formations** (`spread`, `circle`, `hold_line`): combat and squad tactics aren't helper jobs. Look again if golems ever guard.
- **The library as a dependency**: async state between ticks and no saved program counter (see above).
