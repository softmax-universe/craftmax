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

- [ ] `ops/image/test.sh` starts the image against the reference adapter with only the config file and passes the story smoke set.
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
