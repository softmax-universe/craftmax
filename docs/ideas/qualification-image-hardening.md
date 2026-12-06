---
status: idea
priority: medium
issue: 212
source: connector security review (#73); Trivy 0.77.0 qualification image scan
created: 2026-12-05
---

# Pin and reduce the internal qualification image vulnerability inventory

## Problem / Motivation

The #73 audit scanned a real `demo/kit-selftest.Dockerfile` image built from main
6353569: Trivy 0.77.0 reported 5,372 package/advisory occurrences across 2,979
unique IDs, and zero generic secret findings. Counts are inventory, not proof of
exploitability; the accepted security ADR retains image/DB provenance. The
fixture uses a mutable full Bookworm/Node base and includes build tooling. It is
not the future operator-hosted production runtime image (#46), and is never delivered
to the server operator. Ignoring the inventory would make later image scans misleading.

## Proposed Design

Pin an audited qualification base by digest and minimize installed runtime/build
packages without compromising offline qualification. Classify findings by actual
package/reachability, record scanner/database/image provenance, fix exploitable
issues and maintain narrow time-bounded exceptions with an owner. Set an explicit
CI vulnerability budget from that classified baseline; secret findings always
block. Keep scanner results metadata-only so credentials cannot enter logs.

## What Not to Take / Non-Goals

No operator server changes, production runtime image, model/provider choice or weaker
conformance. No blanket suppression of distro, Java or npm vulnerability classes.

## Acceptance Criteria

- [ ] Exact base digest, image ID, scanner/database provenance and classified
  finding counts are retained, with explicit disposition for each blocking class.
- [ ] A justified CI vulnerability budget fails on a seeded new blocking finding;
  exceptions are scoped, owned and expiring; secret findings still fail.
- [ ] `demo/kit.sh --selftest` retains all 139 reference checks and the single-rule
  mutant failure, with no additional failing or skipped required suite.
- [ ] `scripts/check.sh secrets IMAGE.tar` plus the generic image scan report no
  credentials, including deleted lower layers; no operator secrets are used.
