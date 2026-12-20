# Session gotchas: durable invariants

## Scope, identity and evidence

Required invariants:

- Census membership is not executable-AST/capability approval. New non-test JS in census trees (including offline `evals/replay/`) needs its reviewed package entry; fixture-only is not an exemption. A no-hash-refresh restriction can conflict with executable-identity changes: obtain the owning-session scope ruling before implementation/expensive CI. Never hide modules in excluded paths or bulk-refresh unrelated snapshots. Focused metrics tests do not discharge census failures (PR722); PR498's missing `evals/replay/action-audit.mjs` was already fixed by PR573.
- Model request identity includes schema (`minds/model-port/port.js`). Even a canonical enum correction can break replay while the reply remains valid. Compare parent/candidate; never alias keys, relabel recordings or weaken tests. Set aside an unshippable candidate rather than force a PR.
- Missing external train harness/revision or raw failing RCON command/response/trace is an evidence prerequisite, not a reason for a speculative patch. Check the filed curriculum revision: quick/standard/full-10x, not adaptive.
- A shared daemon-fixture failure is not provider rejection. `connector/paper/native-command-deck.test.mjs` still launches daemon-only `examples/flightdeck/run.mjs`; route common baseline failures to the repair owner. Archival is not repair; preserve CI/main-health gates.
- Public target is `softmax-universe/craftmax`: read current repository metadata and exact PR head/base before writes; predecessor names/PR numbers do not establish identity. Public availability never authorizes private-history/tape publication, unarchive, visibility changes or automatic ports. Publish generalized rules/public links only; private references stay in handoffs.

Suggested mechanisms: run `node scripts/check-send-site-membership.mjs` before expensive tests. It checks direct membership using Git/snapshot inclusion rules, not changed AST/calls, removed entries or transitive imports; full `node --test driver/test/send-site-census.test.mjs` remains required for source changes. `session-gotchas-probes.json` schema/membership preflights are drift checks, not scope authorization, provenance, full census or replay acceptance.

## Session outcomes, holds and routing

Required invariants:

- Invalid/timed-out Vetter is no verdict; preserve holds/restrictions. Validator errors (`note_rationale.nonempty_strings`, `wait.typed_explicit_target_or_deadline`) do not authorize unchanged retries, cap raises, fabricated targets/deadlines or human escalation of internal routing. Never invent validator fields.
- Cleared holds/timers/`auto_resolved` never amend explicit restrictions, including no-redispatch/no-mutation restrictions. Manual queue removal or routing failure is not re-enqueue authority: preserve head/approval/queue until explicit manager intent or canonical routing restoration.
- Merged/green is not settled. Preserve head/check receipts; stale DAG completion rejection goes to CP owner, not reopened PRs or repeated rejected completion.
- Reconcile unknown `session.create` outcomes before resending. A new request ID, timeout or cleared hold is not an authoritative outcome; keep identity privately and do not equate missing reply with absence.
- Save failure is not a product/disk/DB diagnosis. Read back WIP/PR/external effects before resend. No state deletion, unrelated kills or storage bypass. Process exclusion needs the writer path, live handles and why existing locks fail.
- Repo-manager cannot `raise_caps`: inspect live progress accounting/holds and escalate exhausted authority. Reuse the same suite/base's fix-main owner, attaching evidence rather than duplicate repair. For `unknown_skill`, check the exact skill on the worker; pool/OS does not establish availability. No unchanged retry.

Suggested mechanisms: reread latest directives and typed hold/wait state, reconcile authoritative side effects, then resume existing WIP/PR. Group by card/error: sampled labels/counts are not distinct causes or lock/disk proof; released/waiting is not a failed test. Genuine external pending conditions use typed waits; internal reconciliation goes to its existing owner. Quiz rubrics are preflight, not automated reconciliation; hosted reads have no <2s guarantee.

## Physical fixtures, packaging and disconnects

Required invariants:

- Kit packaging works from tracked source before SDK prepare: root `spec/v0.1/` and `LICENSE`, not ignored `sdk/js/spec`/license outputs. Public PR4 already fixed the repeated demo ENOENT; do not propose it again.
- Establish actual owner XYZ/helper initial state before effects; restore caller physics policy on success and failure. Elevated-spawn/controlled 600ms mine-column failures are fixture setup evidence, not replay-regression proof. Never enlarge deadlines or count unadmitted jobs as passes.
- Face Presence: explicit `helper hud <id> --mood <mood> <text>` overrides legacy inference. Cosmetic poses never own active/walking motion; swept-body guards cover settle and bounce. Consume suppressed completion bursts without cancellation replay; clear must not bake cosmetic height into the Fabric anchor. Village builds both adapters with pinned JDKs; native mocks are not visual proof.
- Oversized `area-max-cells` can produce illegal >96-cell v0.1 receipts and immediate 1006 retries. Clamp the plan and collect snapshots before effects; never relax receipt validation or truncate evidence. Repro: `connector/paper/area-cap.sh`; causal audit: `docs/evidence/reconnect-area-cap/`.

Suggested mechanisms: reuse existing guards, not duplicate fixes:

- `node --test --test-name-pattern='builder works from tracked source' driver/test/kit.test.mjs` (clean packaging without SDK prepare).
- `node --test evals/test/spawn-position.test.mjs` (XYZ convergence/policy restoration).
- Paper `HelperBubblesTest`, Fabric `FabricPresenceTest`/`FabricBubbleTest` for presence.

Kit/spawn guards were measured <2s; delayed real-Paper qualification is separate.

## Exact-head CI and source-bound product evidence

Required invariants:

- Approval binds the final exact head, including docs fixes and necessary base integration. Provider refusal is no verdict. Read live protection, effective rulesets and explicit acceptance; historical strict-base wording is not current policy. Integrate for conflicts/actual requirements, not merely because main advanced; changed heads still need applicable approval/checks. Never weaken protection to avoid churn.
- PR-required checks are not repair full-matrix acceptance. A green PR gate does not prove full main green; cancelled is not success. Diagnose cancellations separately from preceding failures (PR4 annotations explicitly reported 15m0s maximum execution time, also on the earlier base); do not invent cancellation dependencies or rerun-as-fix. Ordinary features do not inherit repair-specific postmerge waits; explicitly assigned postmerge obligations stay with their owner.
- Synthetic-merge checkout can invalidate D1b evidence without conflicts/local failure: inspect checkout SHA, integrate manifest drift and recapture, never substitute head-only CI. D1b identity covers every watched path, including story/preview additions.
- D1b requires six real CLI executions: US-OWN-05/07/20 x minor/adult, fresh owned Paper/current jar/`CRAFTMAX_FILL_AREA=true`. Retain command/stdout/stderr/exit, `checkStoryExecution`, complete manifests and unchanged capture source/history. Never rehash outputs or pass failed prefixes. PR177 contains six replacement captures/history; evidence edits changed its head, invalidating the earlier approval. Drift/JSON checks are not execution provenance. Preserve code-red non-fix holds; no cap resets, model selection or protected-origin pings to manufacture progress.

Suggested mechanisms:

- Optional binding-only preflight: `test -n "$REVIEWED_HEAD" && test "$(git rev-parse HEAD)" = "$REVIEWED_HEAD"`. Independent reviewer supplies the SHA; this proves neither authenticity, protection nor CI.
- Reuse `node --test --test-name-pattern='D1b retains exact-source product executions' evals/test/d1b-product-evidence.test.mjs`. It checks six pairs/commands/success/complete manifests/hashes/roof thresholds and rejects stale hashes, duplicate pairs, wrong commands and failed exits in-memory (<2s measured). It omits historical git-show; full applicable tests and six captures remain mandatory.
- Full-matrix evidence needs exact headSha/event/all selected jobs/terminal aggregate, not only required checks. Pending: typed exact-run wait. Terminal failure: existing owner, no unchanged redispatch/duplicate repair.

Keep quiz recurrence rows separate; prune narrative/history rather than durable invariants. Notes stay <=4000 tokens; these mechanisms add no new CI gates or waivers.
