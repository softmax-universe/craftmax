---
status: in-progress
priority: medium
issue: 46
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Package the helper runtime as our hosted service and as an image the server operator can run and update

- **Tracking issue:** [#46](https://github.com/softmax-universe/craftmax/issues/46)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [aide-shim](aide-shim.md), [mesh-and-credentials](mesh-and-credentials.md)
- **Stories:** US-SRV-06, US-OPS-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-image` ([tests](../tests.md))

## Problem / Motivation

The server operator decides where the runtime runs. Both options must be the same build: a service we operate, and an image the server operator starts with a config file and updates on its own schedule.

## Proposed Design

- One container image: connector, shim, runtime, minds. Configuration is a single file (server list, credential paths, model endpoint, limits) plus a health endpoint.
- Versioned and signed; the image states its interface version and refuses a server on a different major version.
- A written install and update procedure for the server operator that names no internal component.

## What Not to Take / Non-Goals

- Kubernetes manifests for the server operator's cluster.
- Bundling a model.

## Acceptance Criteria

- [x] `ops/image/test.sh` starts the image against the reference adapter with only the config file and passes the story smoke set.
- [ ] Upgrading the image from version N to N+1 with helpers mid-job loses no job (they resume from state).
- [x] The operator-facing install doc passes the partner-boundary probe.

## First packaging slice (Part of #46)

[Image foundation and remaining scope](../../ops/image/README.md) packages the
landed authenticated binding and bounded shim with pure minds, not the full
backend/job supervisor. Non-root/read-only runtime, external private bearer files,
one immutable config snapshot, persisted receipt custody and loopback health are
exercised with actual container processes/sockets against a synthetic endpoint.
This does not count as the story smoke set or lossless job resume.

The operator install document passes `python3 ops/image/boundary.py` (6 forbidden
terms, 0 matches) and `python3 -m unittest discover -s ops/image -p test_boundary.py -v`
(3 tests, including all 6 terms in both cases and missing-document refusal).
That closes the vocabulary box only. The complete-service story and mid-job
resume boxes remain open; the install procedure explicitly remains drain-only.
`ops/image/check.sh` is NOT an alias for the future `ops/image/test.sh` acceptance.

Local distribution uses `manifest.py create/verify`: whole docker-save archive
SHA-256, immutable local image/config IDs and version/interface/scope metadata, with an
independently approved manifest pin checked before load. The pin is not a
publisher signature or registry digest. `check.sh` performs a real save, verify,
load and offline version run. Registry publication, publisher signing identity
and hosted cutover are separate release work, not #46 acceptance prerequisites.

Required invariant: image replacement preserves job intent, resumes from current
authoritative state and never promotes an uncertain action to success. Suggested
mechanism: a durable supervisor above the landed session seam, reusing the
existing resume-from-state reducers. Receipt persistence alone cannot satisfy it.

## Selected-event compatibility slice (Part of #46)

The [private numeric carriage](../../connector/runtime/README.md#private-selected-event-numeric-carriage-part-of-46)
preserves schema-valid fractional health through the frozen integer-only SDK.
It uses shortest-decimal mantissa/exponent integer limbs and inverts them in Node
before backend WebSocket delivery; schemas/SDK/game wire stay unchanged. Literal
marker maps are escaped, not reinterpreted. Actual authenticated socket diagnostics
exercise hp19.5,19.333333333333332,0.1,20 plus whole-payload equality; cross-language
tests retain 2,011 exact binary64 values. This closes the numerical prerequisite,
NOT either remaining acceptance box. Complete product supervision, actual Paper
story smoke (T-OPS-image / US-CKE-06 / US-OPS-05 per Repo Manager ruling) and
N -> N+1 mid-job replacement remain open; there is still no `ops/image/test.sh`.
## Complete live product / config-only Paper smoke (Part of #46)

Product target and reproducible command (`ops/image/PRODUCT.md`, since removed):
`AIDE_SOURCE=/absolute/clean/pinned/backend bash ops/image/test.sh` builds the
actual pinned backend plus product supervisor, verifies its docker-save manifest
before loading, and starts from one config plus external credentials/state. The
parent owns only disposable Paper/owner/claim/world provisioning and independent
observation. The image executes the real move-block reducer in the backend policy.

The smoke has four tests: operator and hosted-service live jobs, a stalled-recorded
endpoint/persistent-operator-kill canary, and nonempty required-case coverage. Both
placements and the canary use one byte-identical image ID. The retained successful
run has 13 actual action/outcome/audit attributions (six per completed live job, one
canary stop), four goal-cell mutations in the two completed jobs, 12 independent
block views, full declared allay inventory before/after, owner and persisted claim
checks, three recorded admission requests, and six pre-launch version refusals.
An actual backend SIGKILL fences the hosted-service process; SIGTERM does not
create an operator kill; SIGUSR1 persists kill and preserves unfinished intent.
Existing-state restarts refuse rather than replay. Exact final-head image/archive
pins, command outputs and private evidence locations are recorded in the PR.

The historical US-CKE-06 is canonical US-SRV-06: source commit
`1a26d4cfd34227fb61ee932185df24af1d08a885` (#221) changes both catalog and idea
references while preserving startup AND mid-job obligations. Only its startup
portion is qualified here. US-OPS-05 stop/canary is exercised; full rollback with
NO LOST JOB and original N -> N+1 mid-job acceptance remain UNPROVED for leaf B.

Atomic leaf-A contract pins (B consumes these exact schemas unchanged):

- `connector/runtime/product/config-v2.schema.json`: SHA-256
  `5d607aab36c7058e90a58812159978649fb3fe8c729ca789cc626132d8e985a2`.
- `connector/runtime/product/job-v1.schema.json`: SHA-256
  `7d7a65db6d87c78a4fd9cb0fec0c5bd91cc42b7e03a275591e26f4a4fab5ef00`.
- Field/error/migration/uncertainty definitions (`connector/runtime/product/CONTRACT.md`, since removed).

`ObservedJobRuntime` stays legacy-callback/product-unreachable. No fabricated
claim/custody revision or resource identity is supplied: all resume is refused
until #296/#71 qualifies the authoritative producer and complete host. Keep
installation/update drain-only and issue #46 OPEN. No registry, signing or
production hosted-cutover delivery is claimed.
