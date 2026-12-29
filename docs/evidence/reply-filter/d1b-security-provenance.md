# GitGuardian incident 42747904: exhaustive nonsecret provenance

## Required invariant

Preserve truthful failed-run evidence and all security gates. Resolve the actual finding using the supported GitGuardian workflow, not by inventing a passing check, deleting evidence, rotating unrelated credentials, or treating an unresolved failure as green. This document establishes nonsecret provenance, not private dashboard access or incident closure.

## Evidence

GitGuardian check 147627399175 reports Generic High Entropy Secret at commit 3094a3530c3cc382a721e4d8d2e8b6d80fb09f87, `docs/evidence/reply-filter/d1b-d0c3b8c-before-trace-fix.jsonl:1`. Its API output and empty annotations do not expose the exact matched substring. The dashboard redirects to login; the browser credential vault has no saved logins. No incident change has been made.

The entire reported line is parsed and accounted for by `node --test evals/test/d1b-security-provenance.test.mjs`. The test pins the original evidence bytes and reads a pinned archive of the original 621 Git blobs, so it does not require unreachable branch commits in a fresh clone. Export provenance and format are documented in [the fixture README](../../../..//evals/test/fixtures/README.md). No fixtures are generated during testing:


- 621 source-manifest values each equal SHA256 recomputed from the original Git bytes at a7d720257b4759c7bb10529699207420b565278f, the assembled pre-fix parent. This is not a comparison with today's mutable source.
- Manifest keys are exactly the tracked source paths for that revision.
- All seven remaining metadata values are checked exactly: story ID US-OWN-05, authenticated class minor, public CLI command, process exit 1, null error, failed-story stdout containing `0 !== 1` and an empty transcript, and empty stderr.
- The artifact remains a real failed execution, never a pass. Its filename labels the main integration; its exact measured source is a7d7202. The later trace repair explains why one source path differs at artifact-introducing commit 3094a35.

An independent read-only review verified the original blob f813dd4758e3a0b6d8a012a02f9978c9d14412f4, 74,424 bytes, one line, no duplicate object keys; 628 scalar values total. Every scalar is either proven source-content hash or explicit public failure metadata. Thus any value matching the detector on this line is nonsecret, although its specific substring was not observed.

## Suggested resolution mechanism

An authorized GitGuardian user can inspect incident https://dashboard.gitguardian.com/workspace/679300/incidents/42747904?occurrence=322769982 and classify it as false positive with this provenance. GitGuardian also supports an explicit audited `Skip: false positive` action in GitHub check UI when enabled; that is an acknowledged exception, not a clean scan. A PR comment mentioning @gitguardian may synchronize notes if the workspace enables it, but does not itself close the incident.

Reference: https://docs.gitguardian.com/internal-monitoring/prevent/detect-secrets-in-real-time-in-github . Do not change workspace/repository scanning policy or rewrite branch history merely to hide this artifact. Final security readback is still required.
