# Live recorded-job product (Part of #46)

This target is a live, single-instruction service, not a recovery release. The
`runtime`/`verification` targets and strict configVersion1 remain the foundation.
The separate `product` target adds the actual pinned AIDE backend, an authenticated
local platform relay, a product supervisor and the real pure move-block reducer.
It does not import `ObservedJobRuntime` or admit any legacy-callback module.

## Build and start

Install driver/connector/minds dependencies and the locked Python runtime
requirements. Supply a clean authorized aide-harness-v4 checkout at
`a95c88151e4b7ad1cbe33f611f37be59cb43a2a1` as `AIDE_SOURCE`. No inference key is
used. Stage new tracked inputs, then:

    AIDE_SOURCE=/absolute/pinned/backend bash ops/image/test.sh

`test.sh` builds the product target, saves a real image archive, verifies the
content-addressed manifest before loading it, then owns a disposable Paper server.
Its parent harness provisions the owner/helper/claim/world and the external
recorded-only model endpoint. All helper execution happens in the image: the product host runs the fixed `product/policy.mjs` reducer; every act crosses the
actual Controller, registered product-port coglet, AIDE interface, first-frame-auth
loopback relay and `connector/aide2.mjs` before the original SDK envelope reaches
Session/SDK/Connector. The backend registers only the interface, message router and
volatile product port: no speaker, Factory, inference provider or replaying outbox. The harness never
substitutes a game endpoint, computes helper actions, or manufactures receipts.

The recorded endpoint accepts the existing purpose/prompt/schema request shape
for `product-job-admission` and returns the pre-recorded immutable typed goal.
The response must equal that goal exactly. This is a deliberately narrow
recorded-only move-block host, not natural-language grounding, inference, a
configurable code loader, or arbitrary job support. The core executes its real
stop/goto/dig/goto/place/reply work and consumes actual adapter results. Replanning
is refused rather than choosing a model or enabling unsupported recovery.

`IMAGE_EVIDENCE_DIR` must be a NEW private directory if supplied. Failed runs retain
Paper/backend/policy/journal/container output. Neither an unavailable backend nor
an empty/failed/skipped placement report qualifies. Local archive pins are not
publisher signatures, registry publication or production hosted deployment.

The product command is `product --config /config/service.json`. It accepts only
configVersion2; the exact schemas and error/migration boundaries are in
[`CONTRACT.md`](../../connector/runtime/product/CONTRACT.md). All servers and the
recorded model endpoint use external private bearer paths, never values in config,
argv, durable snapshots, image layers or inherited inference environments. State
is UID-owned 0700; config and bearers are UID-owned 0600 non-symlink regular files.
Both `/run/helper` and `/tmp` tmpfs mounts are required with read-only roots.

The v4 backend runs its fixed registered coglets as ordinary child processes;
there is no legacy bubblewrap policy runner. The product owns only trusted,
shipped reducer code, never model-provided programs. Required invariant: run
non-root, read-only with capabilities dropped and `no-new-privileges`; standard
Docker syscall/process-path profiles suffice. The original SDK peer UID/PID,
per-send grant/route fences and endpoint owner-text moderation remain mandatory.
No capability or namespace-profile relaxation is needed for this product.

## Authority and durability

The supervisor owns a nonblocking exclusive local state lock and a measured
UID/PID enrollment for its one Session. The actual binding validates SDK/server/
body/schema identity and authenticates the surface peer. A fresh successful
`mc.stop` receipt precedes live job admission. Every send checks current grants,
route generation/token, incarnation, deadline and owner-bound text context; the
adapter retains final authorization and moderation. The relay rejects missing or
changed owner identity/offline observations and fresh appearances require a new
instruction. These fences are not exclusive world/container custody leases.

Before every dispatch, policy writes the immutable goal, reducer memory, logical
ID and complete SDK act envelope to one fsynced atomic job journal. The supervisor
reads that private journal, validates unchanged original authorization/goal/audit
and requires a unique PREPARED exact mapping before releasing it to Session.
The unchanged endpoint separately fsyncs the SDK-to-game correlation and actual
outbound game request before WebSocket write. Actual terminal outcomes are saved;
no ACK, timeout or missing receipt creates success. Shutdown fences/reaps writers
before converting remaining prepared mappings to uncertainty. Failed/corrupt
journals do not become new jobs.

Health `/ready` is loopback-only and requires live backend, Session, grant and
actual binding route; malformed relay input or policy/backend death makes it
unready and stops the product. `/live` is process liveness, not job completion.
Bounded SIGTERM deployment stop is distinct from SIGUSR1's persistent operator
kill. Neither signal resets the SDK kill latch or authorizes replay.

## Deliberate compatibility boundary and handoff

No v1 state migration, receipt-only job inference, auto-reconnect, grant renewal,
old-envelope re-epoch/re-deadline, kill reset, or resume is implemented. An existing
v1/v2 job is never silently started by a replacement. `require_resume` refuses even
self-asserted authenticated custody fields: the authoritative producer and complete
host under #296/#71 remain unqualified. Reserved resume authority fields describe
what B must preserve, not an authorization API B may bypass.

Keep updates DRAIN-ONLY. Preserve the entire state and owner-text ledger. A failed
canary cannot be rolled back mid-job by deleting state or creating a new epoch.
Leaf B owns actual N -> N+1 mid-job reconciliation/rollback/no-lost-job proof and
must route the qualified custody-producer prerequisite if it needs admission.
Original issue #46 and the mid-job acceptance box remain open.

Story alias provenance is real source history: merged commit
`1a26d4cfd34227fb61ee932185df24af1d08a885` (#221) changes US-CKE-06 to US-SRV-06
in both `docs/stories.md` and `docs/ideas/runtime-image.md`, retaining config-only
startup AND no-lost-job mid-job replacement. This leaf's startup smoke must never
be reported as the whole story, nor stop-only checks as full US-OPS-05 rollback.
## AIDE 2 migration checks

Required invariant: product startup imports neither historical shim module and
all recorded job acts traverse AIDE 2 (SDK 0.6.0), without changing the journal's
original SDK action ID, epoch, arguments, correlation or absolute deadline.
Only the exact backend pin changes in the existing config/journal shapes; old
backend pins fail validation. Existing state remains resume-refused, not migrated.
Historical shim files stay in source and the verification target only; neither
runtime nor product layers copy them.

Suggested mechanism: run the Python product suite and public AIDE2/relay tests.
With a clean authorized v4 checkout, build the tracked-source context and set
`PRODUCT_TEST_SOURCE` to its extracted `product-backend` directory (install the
controller's locked dependencies there) for `node --test
connector/test/product-backend.test.mjs`. These tests boot the actual backend,
observe a persisted AIDE act request, match the exact prepared envelope, return a
terminal receipt through AIDE, and test kill/EOF without replay. They are not
Paper acceptance; `ops/image/test.sh` remains the physical placement smoke.
