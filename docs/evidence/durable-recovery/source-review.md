# Independent durable-source review

Part of #56. Code-correctness approval is not complete physical acceptance.

Source reviewed: `f24cac1647d3476f2e292b5c099710f7a0c2869b`.
Base: `289a53597dc7d66bf0b3c8d5dafeb471466d8831`.
Independent reviewer: `sa-0-c85e1779`. No repository edits or GitHub writes.

Verdict: APPROVE for code correctness on faithful implementation,
correctness/impact, and repository/partner-boundary axes; no blocking findings.
The reviewer explicitly requires the PR remain draft until full physical capture.
No production custody/text/authority delivery, physical fleet capacity, live model,
provider choice, or launch threshold is claimed. Archived load work is not a pass.

Independent execution:

- Guarded memory/build/haul/remaining recovery suites:443 passed.
- AST send-site census including hostile mutation probes:21 passed.
- Doctor with probes/quiz:98 checks passed.
- Recovery-runtime suite: all nine family SIGKILL tests passed before the initial
  command hit its600-second tool timeout. Separately reran remaining publication
  and safety tests:10 passed. This is partitioned verification, not a successful
  uninterrupted whole-file command.
- Four adversarial probes passed: latest wait superseding intent during an
  unresolved stop; oversized receipt fencing; denied safety-stop authorization
  waking/fencing an unresolved task; changed custody after disk reopen yielding
  stop/help without mutations.
- Diff whitespace clean, exact HEAD unchanged, working tree clean.
- Opt-in physical command without opt-in produced nine skips, NOT Paper proof.

## Earlier audit findings and repair

The independent initial audit `sa-0-75d84875` on `04a054e8` found two defects:

1. Successful independent stop did not wake a dispatcher whose original task
   promise never settled. The existing test resolved that promise from its stop
   callback, masking the stall. Parent reproduced the new owner-wait regression:
   zero passed/one cancelled, exit1. The repair wakes on supersession, awaits the
   stop barrier and checks current outbox before interpreting obsolete receipts.
   New tests retain both late-success and late-rejection probes, and demonstrate
   replacement come work after stop without waiting for the original dig.
2. Linear trial-index modulo sampling selected only four of mine's twenty
   baseline actions, never its dig. Replaced with a seeded shuffled permutation,
   mandatory mutation-class representatives and a twenty-distinct-cut assertion
   when enough actions exist. Physical diagnostics retain selected action kinds;
   drop assertions require a new matching event within this trial.

Parent final source execution after repair: guarded minds980/980, zero failures,
cancellations or skips,626086.50331ms; driver958/958, zero failures/cancellations/
skips,146741.378458ms; actual Gradle test jar BUILD SUCCESSFUL2m24s,26JUnit XML
files/454tests/zero failures/errors/skips; doctor --run-probes --quiz PASS98.
Initial driver957/958 failed the changed recovery-module AST identity as intended;
reviewed only that module's two added wake/resolve calls, retaining all existing
send-site signatures and product-unreachable classification, then reran958/958.
The initial new replacement-come test omitted the required fresh state updates,
failed1/2, then was corrected to supply the existing state contract and passed.
No assertion or acceptance gate was waived.
