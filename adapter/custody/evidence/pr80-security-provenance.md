# PR80 security check: exact source-hash provenance, unresolved remotely

## Required invariant

Keep production grants OFF, truthful historical evidence and every real security
check intact. A locally proven false positive is not a passing GitGuardian check.
Do not rewrite preserved history, delete evidence, add blanket exclusions, refresh
historical source hashes, fabricate a check, or use a skip action as acceptance.

## Exact finding (values redacted)

GitHub check run `149417334446` at
`be9692502c267ec43ba781d016d29b566be2e858` completed FAILURE. It reports two
Generic High Entropy Secret occurrences in incident `42747904`, workspace
`679300`, across 27 scanned PR commits:

| Occurrence | Introducing commit | Artifact and reported line |
| --- | --- | --- |
| 323301697 | ce8da6cd208a8896f409af253c9b8aedb943bbf7 | native-language-table-paper.json:222 |
| 323416720 | be9692502c267ec43ba781d016d29b566be2e858 | native-ordinary-item-refusal-paper.json:96 |

Both files are under `adapter/custody/evidence/`. Both exact reported lines are
`"adapter/src/main/java/com/softmax/craftmax/adapter/wire/TokenFile.java": "[REDACTED]"`
inside `sourceSha256`. Each value is a 64-character lowercase hexadecimal digest
that equals SHA256 of that source file's original Git bytes at its corresponding
introducing commit. The public source filename mentions tokens; the manifest
contains the source-file digest, not a token or token-file contents.

Reproduce without displaying either value:

    python3 -m unittest discover -s adapter/custody -p 'test_security_provenance.py' -v

The regression also rejects changed source bytes, a changed manifest value and
a different reported line. It reads immutable historical Git blobs, not today's
mutable checkout. `probe_events.py:94-115` constructs this manifest with SHA256
of source files. Both historical artifacts remain byte-for-byte unchanged.
The check exposes no matched substring beyond the reported scalar line;
annotations are empty. This establishes the full scalar's noncredential origin,
not access to private detector details or incident closure.

## External remediation boundary

The GitGuardian dashboard incident URL redirects to login. On this worker the
browser vault has no saved login and there is no GitGuardian/ggshield environment
credential. The GitHub check response offers no actions (`actions=null`). No
incident status or scanning policy was changed. No credential was rotated because
the observed values are recomputable source hashes, not authentication material.
Adding `.gitguardian.yaml` is not a repair of the server-side GitHub App scan.

An authorized GitGuardian operator can inspect the exact occurrences and classify
this incident using the provenance above. Retain the real security check and
read its result back on the exact PR head afterward; no waiver or skip is
acceptance. Official check-run behavior:
https://docs.gitguardian.com/internal-monitoring/prevent/detect-secrets-in-real-time-in-github

Suggested mechanism: a deterministic exact-head GitGuardian SUCCESS predicate,
not an LLM polling loop. A new push may add another occurrence of the same source
hash; it cannot remove historical occurrences from an all-commits PR scan.
Proof SKIPPED is separately not acceptance, and the six protected Actions contexts
must also pass before the parent can land PR80.
