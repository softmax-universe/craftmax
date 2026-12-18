# Issue 996: retained fountain latency evidence (not a product fix)

Product revision: `a7379181f576e22d60974474a3cc4e9be807372b`.
Train revision: `5bbbd4e638e843636b1d9258ef02d3987518c9a1`.
Run: `2026-12-18T04-05-02.509Z`, L1 run UUID
`e840c3c3-1921-4cf3-baaf-07fd572241ff`.

The original append-only file was read on the training runner:
`/home/ubuntu/.craftmax-train/episodes/2026-12-18T04-05-02.509Z/L1/events.jsonl`.
Direct SSH failed; read-only Python commands through the existing AWS SSM
RunShellScript route succeeded. No service or authorization policy was changed.

| seq | Unix ms | event |
| --- | --- | --- |
| 444 | 1797566945556 | episode_started |
| 454 | 1797566946197 | gaze_grounded at (296,76,8) |
| 456 | 1797566947925 | prompt_sent |
| 457 | 1797566948104 | chat_admission accepted, steering false |
| 458–687 | subsequent observations | exactly 230 body_state rows |
| 688 | 1797566974281 | episode_gates: first reply 184 ms, first action null |
| 689 | 1797566974281 | episode_failed: latency-budget |

The admitted prompt was: "Build a round stone-brick fountain with a water basin,
a central pedestal and a spout on top."

Unlike the dashboard's filtered/truncated projection, the original file confirms
there are no action or deck_trace events between admission and gate evaluation.
The budget remains 8000 ms first reply and 20000 ms first action. The null action
latency correctly fails the gate. First reply is observed through overview chat;
it does not establish a planner result or completed construction.

The first post-admission body observation has helper position (250,80,10) and
owner gaze on stone at (296,76,8). This is context, not proof of the missing-action
cause. The retained event rows do not include the model decision or validation
outcome. An empty-plan explanation is not established; that path already has a
validator guard and tests at this product revision (see issue-959 investigation).

The runner's live-runs directory was empty when inspected, and no daemon.log
was found beneath its state root. System journal for the incident interval did
not expose planner results. A fresh isolated reproduction with native model and
product journal retention is needed to identify the fault before choosing a fix.
Do not relax gates or count pre-prompt actions as this turn's first action.

Required invariant: diagnose the missing dispatch, add a permanent red/green
regression, obtain independent review, and merge with exact-head required CI.
This note is partial diagnostic work only, not fulfillment of issue 996.
