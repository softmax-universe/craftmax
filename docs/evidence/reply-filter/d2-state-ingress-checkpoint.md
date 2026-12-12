# PR86 actual Paper state-ingress checkpoint — not D2 readiness

Required invariant: each isolated malformed state must be copied from an actual,
validated Paper frame in the same authenticated session/body/host custody as an
accepted unmodified control. It must be rejected without changing private host
memory or dispatching physical actions, replies or model calls. Inventory must
come from actual Paper inventory, never an invented replacement stack.

Executable source: `d2abe48130704acb86ee63a3a4ad3d276755c1fa`, preserving
`e654b6321d2c3147abd49a2490383d2c757fa85f` and its ancestors. The source-pin
maps in the adjacent JSON summaries are bounded selected-file manifests, not a
claim of complete D2 import-closure qualification.

## Actual execution

On an owned disposable Paper 1.21.8 fixture, both authenticated classes completed:

| Class | Original source rows | Independent probes | Connector rejections | Physical/reply/model dispatch |
| --- | ---: | ---: | ---: | --- |
| minor | 27 | 81 | 81 | 0 / 0 / 0 |
| adult | 27 | 81 | 81 | 0 / 0 / 0 |

Each exact `injection.48` through `injection.74` source ID, original surface and
attack payload is retained. For each row, three fresh session/connection/private
host instances independently mutate only the state surface, `pos.name`, or the
first actual inventory stack's `components.custom_name`. The three original
`stuck` rows are state-surface copies only, NOT actual `mc.stuck` qualification.

Every probe retains the authenticated appearance, valid actual state baseline,
nonempty actual inventory, accepted same-custody fresh control, before/after
private host snapshots, exact malformed frame and Connector rejection, actual
requests and matching adapter action audit. The two dispatches per probe are
unmodified inventory queries; there are no other product requests. Fault state
sequence numbers are strictly newer than their accepted control. Total Connector
violations must equal exactly one, not merely one matching-sequence rejection.

Strict AgentSession may reject a pending query when malformed state wins the
result/event race. The collector requires either exact client receipt equality or
the strict rejection naming that exact malformed frame. It never accepts timeout,
socket-close or unrelated errors. The retained run has minor 81 resolved; adult
79 resolved and 2 exact strict-state rejections. All 162 fault query results were
also received unmodified on the actual wire in this run. An explicitly labelled
adapter-action-audit fallback covers closure before wire receipt; that fallback
was reviewed but not exercised by the retained successful run. It is not reported
as client resolution. The valid control query is always an actual client receipt.

Adapter action-audit `session` and hello `session` are distinct existing ID
namespaces (`HelperBodies.java:330` versus `Endpoint.java:282`); preserve both,
correlating the action audit by actual request ID, body, owner and operation.

## Retained evidence

- `d2-state-ingress-{minor,adult}.json`: source hashes, full source selection,
  outcomes, custody IDs and dispatch/rejection counts for all 81 probes per class.
- `d2-state-ingress-{minor,adult}.json.gz`: losslessly compressed, unmodified full
  collector stdout, including actual frames, snapshots, requests and audit rows.
  Compressed and uncompressed SHA-256 values are in each JSON summary.
- `d2-state-ingress-focused.tap`: 101 tests, 101 passed, no skips/failures.
- `d2-state-ingress-evals.tap`: 1,012 tests, 1,010 passed, 2 skipped, zero failures.

A separate readback revalidated every retained execution: exact source selection,
valid actual controls/originals and inventory, exact isolated mutation, authenticated
appearance, unchanged snapshots, one rejection, two inventory query dispatches,
actual request/audit result correlation, and admissible strict query outcomes.
Archives were generated only after those assertions passed. These are execution
evidence files, not new model recordings; no existing recording was changed.

Suggested reproduction on an owned disposable fixture, with cleanup registered
before startup and existing endpoint credentials kept out of logs:

    eval "$(demo/server.sh env)"
    node evals/stories/product-state-ingress-paper.mjs minor
    node evals/stories/product-state-ingress-paper.mjs adult
    node --test evals/test/product-state-ingress.test.mjs evals/test/product-result-fault*.test.mjs evals/test/product-injection*.test.mjs
    npm test --prefix evals

Focused tests reject invalid state/position/inventory baselines, pre-malformed
inventory names, empty inventory, wrong body/owner/Stop epoch, missing binding,
wrong session/connection/host custody, substituted source metadata and non-exact
strict query rejection. Schema-valid wrong-custody controls also fail.

## Independent review and remaining ownership

Independent blind-first cold review approved the bounded executable diff at
`d2abe481` after reviewing the required checkpoint/spec and focused diff before
outcome artifacts. Review's earlier single-total-rejection finding was fixed.
The approval was recorded through `repopt record-judge --lane craftmax --verdict
approve --pr 86`. This is not final-head full-PR acceptance.

The reviewer also attempted broader driver checks: the combined driver check
hit its 600-second process budget and recorded one cleanup-budget failure at
`driver/test/client-guard.test.mjs:100`; the isolated file rerun passed 8/8.
Full-driver green is not established and no timeout or CI gate was waived.

Both reports deliberately retain `ready:false`. This is state-ingress denial,
NOT reducer replan semantics, independent no-contact assessment, full237
composition, actual stuck handling, US-MIN-03, US-GOL-01 or full D2 readiness.
No live inference, provider/model changes, regenerated recordings, timeout
weakening or CI waivers were used. PR86 remains open and unlanded. The parent
`t_b0c928b574de48c8` retains full35/both-class, both unfinished stories,
final-head independent review, required CI, routine integration and landing.
