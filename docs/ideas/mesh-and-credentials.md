---
status: in-progress
priority: medium
issue: 45
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Discover mesh servers and issue, rotate and revoke their credentials

- **Tracking issue:** [#45](https://github.com/softmax-universe/craftmax/issues/45)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** connector, ops
- **Depends on:** [connector-core](connector-core.md), [tls-socket-transport](tls-socket-transport.md)
- **Stories:** US-SRV-08, US-OPS-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-token-rotate`, `T-CONN-discovery` ([tests](../tests.md))

## Problem / Motivation

The connector needs to know which servers exist and hold a credential for each. Servers are added and drained while players are online, and a leaked token must be replaceable without an outage.

## Proposed Design

- A server list from a file or URL that the server operator publishes, polled; adding an entry connects, removing one drains (finish results, send no new tasks, close).
- Two valid tokens per server during rotation: the adapter accepts old and new, the connector switches on its next reconnect, then the old one is revoked.
- Credentials are read from a secrets store path, never from the repo, the image or the wire log.

## What Not to Take / Non-Goals

- Deciding per-server versus per-mesh credentials for the server operator; support both.

## Acceptance Criteria

- [x] `T-OPS-token-rotate`: rotating a token under load loses no action results and no helper is unroutable for more than 10 s.
- [x] `T-CONN-discovery`: a server added to the list has helpers working within 30 s; a removed one is drained with zero cancelled tasks.
- [ ] A grep of the image and logs finds no token.

## Partial implementation and evidence (Part of #45)

Opt-in file/HTTPS membership and separately mounted per-server/per-mesh bearer
files; atomic validation, receipt-preserving drain and generation-fenced rotation.
Reference adapter rereads a one/two-token ring per hello. Operator utility issues
random 256-bit tokens into private external files and performs overlap, activation
and old-token revocation without printing values. [Runbook](../../connector/README.md#mesh-membership-and-bearer-files-part-of-45).

`npm --prefix connector run paper:mesh` on the reference Paper fixture passes:
24 unique admitted requests/24 adapter results, two independently world/client/
audit-observed placements, zero cancelled requests; add-to-first-working-result
407.36696499999744 ms (<30 s), rotation-to-fresh-working-result
213.94990400000097 ms (<10 s), OLD hello refused after revoke, zero token matches
in wire/audit/Paper logs. Both removal and rotation preserve a held actual place
receipt. [Raw capture, hashes and verifier](../evidence/mesh/README.md).
These first two boxes qualify this endpoint-facing host component, not production
runtime enrollment, the host server's implementation, fleet scale or certificate issuance.

The image-and-logs box stays OPEN locally: the executable [image/log harness](../evidence/mesh/image-scan.md)
now reuses the actual runtime build path and existing layer scanner, with fresh
authenticated disposable-canary logs and seeded negative controls. Docker daemon
access is unavailable on the collecting worker; offline proof is not an image scan. The immutable authenticated runtime host
has not yet adopted this discovery component; enrollment/grant reconciliation must
remain fenced. Keep #45 open rather than treating a source archive as an image.
