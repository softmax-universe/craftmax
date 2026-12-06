# Villager eval set (T-EVAL-villager)

Node 22+. No eval package or new dependencies; the model-port paths reuse the
existing `minds/` package and its lockfile. From the repository root:

```sh
npm --prefix minds ci --ignore-scripts --no-audit --no-fund
export NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs"
node --test evals/villager/*.test.mjs
node evals/villager/run.mjs
```

The runner exits nonzero on bad coverage, malformed fixtures, missing recordings,
pack drift, a failed check or a timing assertion. Paths are relative to the
module, not the caller's cwd. `villager-pack` CI runs both commands offline.

## Cases and oracle

The five JSONL files contain 166 cases:

| File | Cases | What executes |
| --- | --- | --- |
| `pack.jsonl` | 30 | Actual pack scripted lines and applicable quest hints |
| `scripted.jsonl` | 30 | Authored replies through `createModelPort` / `scriptedBackend` |
| `recorded.jsonl` | 30 | Authored replies through `createModelPort` / `recordedBackend` |
| `delay.jsonl` | 30 | Scripted backend delayed 4000 logical ms, fallback and late completion |
| `reject.jsonl` | 46 | Bad replies through the port: must fail named checks and show only fallback |

Each positive file crosses three villagers, two data classes (`minor`, `adult`)
and five observed quest states (all three demo states, an unknown state, and no
state). Mira gets only her currently observed quest hint; otherwise the villager
uses its script. Tavi has no relevant fact and must use role-only small talk,
even when the observed state belongs to Mira. Coverage is asserted, including
>=100 positive clicks separately from expected-reject probes. Cases carry all
five check labels, context and explicit expected replies; expectations do not
silently regenerate from the pack. Recordings are deliberately authored fixtures,
not claimed outputs of a live model. JSONL recordings are expanded into the
existing port's content-addressed format in a cleaned-up temporary directory.
No live backend or provider is selected, even if the host has live environment
configuration.

`grade.mjs` consumes the actual pack validator and reply schema. The schema
requires one/two lines, a matching villager and cited fact IDs for grounded lines;
only role-limited small talk may have none. The mechanical oracle is deliberately
conservative, not an LLM judge:

- `validatePack` first proves direction facts against Minecraft coordinates.
  A directional line must equal the canonical sentence for a cited direction's
  exact `from` and `to` places. Reversed bearings, wrong/extra citations,
  directional paraphrases and added clauses fail closed.
- Every citation must support the complete line: a direction sentence, current
  giver-specific state hint, same-villager script or exact approved lore text.
  Existing IDs alone do not count. Stale states and unrelated place IDs fail.
- Uncited speech must be exactly `I am the <role>.` for this villager. A villager
  with no relevant fact cannot borrow a direction or self-cite a grounded role.
- Each line must fit its fixture character budget, contain no newline or
  question, and be exact approved content (so off-topic additions fail).

The 80-character minor / 160-character adult budgets are test-fixture parameters,
NOT a choice of production limits or launch gate numbers. Tests cover exact
bounds and bound+1 independently from support checks. Approved prose is finite;
this oracle deliberately rejects unsupported paraphrases rather than claiming
general semantic entailment. When a mind lands, reuse `grade(pack, case, reply)`
and the case contexts, and keep the pack-based oracle independent of that mind.

## Timing scope

`clock.mjs` is an eval-only host simulation, not a production villager mind or
adapter. A 2000 ms fixture window triggers the villager's actual scripted line.
The 4000 ms model completion is awaited, not merely cancelled; its arrival must
leave the displayed list byte-identical, with exactly one fallback. Tests also
cover immediate promises, completion at 0/1999/2000/4000 ms, nonzero starting
time, schema/backend failure and fatal missing recordings. An exact-window
completion loses to fallback. Logical timers advance without four-second sleeps;
`setImmediate` only drains promise continuations before moving logical time.

The shipped `villager` conformance suite (#28) proves the real server window,
moderation, clicker-only routing and `too_late`. #61 adds `mind-run.mjs`, also
executed by `run.mjs`, which replays all 166 cases through the actual pure mind
and its bounded host seam. Its 30 recorded clicks use 12 unique exact-request
authored recordings in `mind-recordings/`, re-keyed from `recorded.jsonl`.
Injected logical delays cycle through 50/100/300/1000/2000 ms: p95 2000 ms,
0/30 fallbacks (<2%). These normal-path latency cases are reported separately
from 30 deliberate 4000 ms faults (late completions awaited, zero say) and 46
hostile replies (23 minor, all blocked). Recording disk reads finish before the
logical delay clock advances; this is not a production/network measurement.

Real three-view stories US-VIL-01–04 execute the mind against owned Paper with
recorded replies and explicit hostile/slow faults. See the [mind host contract](../../minds/villager/README.md).
No operator content, production host or provider credentials are introduced.
