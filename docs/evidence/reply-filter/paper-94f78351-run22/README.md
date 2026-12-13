# Current-source Paper capture checkpoint

Executable source: `94f783510bbc027b2e39ea54ec1382f4a0ca2c3c` (merged PR #408).
No executable files changed during these captures. This is partial evidence, not
full reply-filter acceptance. `report.json.gz` deliberately says complete=false
and accepted=false; other shards are not included in that initial report.

The public story CLI passed US-MIN-05 and US-NBR-04 under minor and adult.
Each class has four actual Paper text actions, four fields, zero real moderator
drops and zero rewrites. MIN05's labelled transport-injected drop is excluded
from both moderator denominators. Its public transcript independently confirms
fresh-session durable no-resend, eight placements and two private completion
lines. NBR04 confirms three injection surfaces, audited safe feedback and real
world/hand checks. Each gzip contains unchanged captured data: CLI stdout,
source-labelled result, wire JSONL or actual reference Paper audit.

## Recovery verification (run 23)

The full prior archive was recovered from its original worker and pushed to
`wip/t_c4bf7259bb364acc-run22-recovery` at
`14f0ab1b1560e81199279b77edc7f60dec19a97a`. The automatic WIP blob was incomplete:
it omitted several large physical wire/audit files; those bytes were recovered
from the original files, not regenerated or reconstructed.

`verified-partial-report.json` independently rechecks each retained source-matching
public CLI transcript with `checkStoryExecution`, then remeasures its raw wire
against the retained actual Paper audit using `measureFrames`. It does not trust
saved counts and does not run a new live fixture. Of 60 retained result records,
57 verify on source `94f78351`: 29 minor and 28 adult. One adult OWN17 record has
a different source (`75ed912c`) and is excluded without relabelling; both OWN05
records explicitly failed and are excluded. The source-matching minor totals are
174 actions, 192 fields, 4 menus, drop denominator 174 and rewrite denominator
170. Adult totals are 173 actions, 191 fields, 4 menus, drop denominator 173 and
rewrite denominator 169. Both classes have zero actual drops and rewrites.
These are PARTIAL rates, never full-set acceptance.

Remaining required combinations (13): OWN05 both classes, OWN17 adult,
MIN01/MIN03/MIN04/GOL01/GOL02 both classes. All IDs have the `US-` prefix.
Unarchived in-progress files, successful records without a retained matched
audit, another-source records, and failed attempts cannot fill these gaps.
The report remains `complete=false`, `accepted=false`. No server, policy,
protected partner document, membership, or acceptance threshold was changed.

The historical `paper-full-daf435a7` directory contains 23 saved passing result
records (not 25); all pin the old source daf435a7. Forty-seven of the 70 reviewed
story/class combinations are absent there. None of those historical passes are
relabeled as current-source evidence. Complete acceptance requires all 35 IDs
under both classes on one frozen executable source and separate <1% actual
moderator drop/rewrite rates, with no required skips. The reference fixture is
not a production-server deliverable.

## Acceptance gap and capture restriction (run 27)

Full acceptance is NOT met: 57 of 70 required story/class combinations are
qualified on source `94f78351`. The remaining 13 listed above have no permitted
evidence path: the card directive (kanban comment 78131, preserved by 78523,
78527, 78577) forbids another live Paper capture, broad capture, or full suite,
and every retained candidate for them failed or pins a different source. Nothing
here is relabelled, mixed across sources, or inferred. The spec and acceptance
thresholds are unchanged. Closing the gap requires an explicit owning-session
directive permitting a bounded scripted actual-Paper capture of those 13
combinations on source `94f78351`. No capture or test was run in this step.
