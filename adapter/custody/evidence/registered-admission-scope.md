# Registered admission integration — incomplete production acceptance

Required invariant remains continuous exclusive world/inventory/equipment/PDC
custody with original epoch/generation/sequence consumption, equal replacements,
retained aliases and denial before foreign effects. No deployment/signing/soak.

Implementation: 5c1df7f, after integrating main 5215f53 through 81d1380.
The registered adapter selected-region entry is now wired to the runtime's native
candidate collector and atomic admission/session publication. This is NOT a
qualified production producer: the production predicate remains false, native
writers deny, containers refuse, rich defaults and complete registration /
interpretation remain unfinished. Unassociated successors close/retain the old
mapping rather than lending a new generation to delayed old actions.

Executed on this integrated source:

- `adapter/gradlew -p adapter --no-daemon --max-workers=2 :test :custody:test check`
  PASS. XML aggregation: adapter 668; custody 404. Zero failures/errors/skips.
  All three pinned native input jars were present. The final run includes the
  real concurrentutil primitive-key lookup control, fourteen modeled sealed-mode
  admission controls, two weak-identity controls, three modeled oriented creative
  controls and the consumer admission-refusal/no-refresh control.
- `adapter/gradlew -p adapter --no-daemon --max-workers=2 jar :custody:shadowJar`
  PASS. Neither modeled grants nor packaging are native production qualification.
- Doctor PASS, 126 checks, before the final concise operational-note updates.
- Six ACTUAL `node evals/stories/run.mjs --id ID --data-class CLASS` executions:
  OWN05/OWN07/OWN20 x minor/adult. Every exit 0, empty stderr, one passed story,
  zero failures/skips. Each row retains its complete 635-file source manifest;
  the runner compared source bytes again after all executions, before publication.
  Artifact: `docs/evidence/reply-filter/d1b-product-stories.jsonl`.
  Owned ordinary unleased Paper was stopped; runner verified ports
  39259/40689/36625 closed. These product regressions do not exercise a monitor grant.

Earlier attempts were retained locally: missing Node deps failed the first baseline;
modeled creative tests initially touched real Paper RegistryAccess. Their boundaries
were corrected and the complete Java suite rerun. No failed assertion was waived.

Independent scoped source review identified an absent CraftChunk getter, strong
identity retention, and unassociated successor-action risk. The first two were
corrected and the last fenced by refusing successors. This was not final blind
acceptance or approval. No `repopt review-bundle` was run in this continuation,
so no new inline cold-review verdict was produced. Full exact-head cold approval,
required green CI and main merge remain outstanding. Keep PR #80 draft; do not
release the dependent or mark the custody prerequisite complete.
