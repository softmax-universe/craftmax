---
status: shipped
priority: medium
issue: 73
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Write the connector security ADR and fix what the review finds

- **Tracking issue:** [#73](https://github.com/softmax-universe/craftmax/issues/73)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** core_design, connector
- **Depends on:** [connector-core](connector-core.md)
- **Stories:** US-SRV-06 ([stories](../stories.md))
- **Tests it must make pass:** `T-BOUNDARY-secrets` ([tests](../tests.md))

## Problem / Motivation

The connector holds credentials for the server operator's servers and carries minors' chat. If the server operator hosts the runtime, our image runs on their network with outbound access to a model endpoint. No threat model exists.

## Proposed Design

- An ADR in `docs/adr/` covering: what each credential can do, where it lives, what a compromised runtime could do to the server operator's world (answer: only what the adapter allows), what leaves the server operator's network when the server operator hosts, and what a malicious adapter could do to us.
- Input limits on everything read from the wire: frame size, nesting depth, string lengths, event rate.
- Dependency and image scanning in CI; no secrets in logs.

## What Not to Take / Non-Goals

- The server operator's server security.

## Acceptance Criteria

- [x] The ADR is merged and each finding is fixed or filed as an idea.
- [x] A fuzz run of 1 million malformed frames against the connector causes no crash and no unbounded memory growth.
- [x] `T-BOUNDARY-secrets`: no token appears in any log, image layer or wire log.

## Evidence & Outcome

[ADR-001](../adr/001-connector-security.md) records credential authority/custody,
the host server-hosted egress, malicious-runtime/adapter boundaries and six dispositions.
F1–F5 are fixed here; the qualification image vulnerability inventory is filed
as [idea #212](qualification-image-hardening.md) in separate merged PR #213.

[Commands and raw captures](../evidence/connector-security/README.md):
production decoder/schema fuzz rejects 1,000,000 malformed frames with zero
crashes under a 128MiB heap (post-warmup heap spread 8,760B, RSS 262,144B).
Actual socket attacks verify route/pending cleanup. `scripts/check.sh secrets
IMAGE.tar` passes canary wire/audit and every saved qualification-image
layer/config check, with generic Trivy scans complementary to exact-token
redaction. This is the internal fixture, not the future #46 runtime image or
the host server staging/production privacy approval. Local and exact-head CI counts are in
the PR body; no model/provider is selected or called.
