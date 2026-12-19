# Runtime-image / log canary proof — Part of #45

Required invariant: both random disposable OLD/NEW bearers must be absent from
all saved runtime image layers/config, exported final regular-file contents and
fresh authenticated rotation logs. A source archive, offline test or missing
Docker daemon is not image evidence. Enrollment/custody, production secrets,
certificate issuance and fleet/runtime adoption are unchanged and unqualified.

## Executable mechanism

    npm --prefix driver ci && npm --prefix connector ci
    python3 -m unittest discover -s ops/image -p test_mesh_secrets.py -v
    python3 ops/image/mesh-secrets.py > /absolute/private/image-proof.json

Use `--engine /absolute/executable-wrapper` (or CONTAINER_ENGINE) only for an
already-authorized local engine. No paid infrastructure or registry publication.
`--offline` exercises fresh authenticated loopback rotation and the scanners;
it exits 2, status `offline-only`, with imageId null. Normal unavailable Docker
also exits 2; failed assertions/builds/scans/cleanup exit 1. Only a fully measured
image AND log pass exits 0. The existing runtime-image CI runs this command and
uploads `mesh-image-proof.json`; its result is not assumed in advance.

The harness reuses `ops/image/context.py` and the `runtime` target of the actual
Dockerfile, with a random isolated tag. The build receives tracked allowlisted
sources, never credentials. OLD and NEW are random 256-bit disposable values in
two private files outside the checkout/context. For the authenticated fixture,
they are separately read-only bind mounted; fixture code and the existing test
endpoint are also read-only mounts, not additions to the image. The runtime is
read-only, capability-free, network-none (loopback only), with no production
server. The fixture reuses the connector, MeshDiscovery, WireLog and existing
endpoint helper: a held OLD result survives rotation, NEW authenticates, and an
actual result echoes both values to exercise historical/current log redaction.
This is synthetic endpoint proof, not fresh Paper or runtime enrollment.

`connector/security/image_secrets.py` supplies both `scan_image` and
`scan_stream`; there is no parallel byte scanner. Scan the actual `docker save`
archive (every layer including deleted lower files and image config), then
`docker export` final regular files, then fixture stdout/stderr and fresh wire
and event logs. Negative controls seed each canary separately into a disposable
synthetic Docker-save test layer and a log stream across a chunk boundary; both
must be rejected by the same scanner. These test archives are NOT claimed to be
built runtime images and are never loaded/published. No contaminated Docker image
is created. All scratch files, archive/log bytes, owned containers and the tag
are removed on ordinary success/failure/timeout paths; cleanup failure fails the
proof. Abrupt OS kill cannot promise cleanup; only remove the exact resource
names in that run's command ledger, never broad prune.

Retained JSON includes revision, proof/fixture/source hashes, build-context hash,
actual immutable image ID and archive SHA256 when available, exact safe argv,
exits, output digests, canary digests and scan counts. It never retains raw
canaries, engine diagnostics, assertion operands, matched snippets or raw logs.
No SHA/tag is invented when Docker is unavailable. Inspect sourceHashes as well
as sourceRevision: local uncommitted edits are not identified by HEAD alone.

## Actual Docker evidence, 2026-12-14

[CI run 49409710267](https://github.com/softmax-universe/craftmax/actions/runs/49409710267)
completed the existing foundation build/checks and the new runtime proof with
exit 0. [Retained digest/count-only report](ci-image-proof.json) records checkout
merge revision `c3c306388771463c95b1fb683430f9ae16a1ed91` for PR head
`e924563b1157b51c57d19cd4a490a1167b98add2`. Every recorded proof/build/connector
source hash was compared to the current branch and matched; the later census
entry changes no image or proof bytes.

Actual immutable local image ID:
`sha256:04ef3d214c9b99924bfa016c447aa5beab1f71e640330ef69ecaf4ab2387f26b`.
Docker-save SHA256:
`0415906296004d14712ce33df705f6e3cb0fe92386b4a86bcbba6a311670cba7`.
All 28 layers / 32,713 regular-file visits / one config: zero findings.
Exported final rootfs: 31,454 regular files, zero findings. OLD and NEW each
successfully authenticate once; two adapter results, zero cancellations.
Wire/event logs: 8,440 / 3,049 bytes, zero findings for both canaries; stdout and
stderr also scanned. Both individual canaries are detected in seeded layer and
log controls (two detections each). All build/save/export/fixture/cleanup command
exits are zero. This satisfies the image/log canary acceptance only; no runtime
enrollment, production host, Paper rerun, registry publication or adoption claim.

Local regression evidence: new harness 8/8, focused Node mesh/evidence 16/16,
existing image scanner 5/5, AST census admission 1/1. Ops suite: 147 pass, two
explicit skips, zero failures. Installed doctor initially rejected the inherited
`approvals.mode: auto` and an over-budget note; the note was shortened, policy
was not weakened. Current repoptimizer `b718f89094cc40dcbd36db7b1a35ac2021e8da43`
via `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`
passes 165 checks, with one existing source-hash-freeze warning.

## Local unavailable evidence, 2026-12-14

This worker has Docker but `docker info` exits 1: daemon socket permission denied.
`sudo -n docker info` also exits 1 because no-new-privileges prevents elevation.
No permission/host changes were attempted. This local run did not qualify the image.
`local-image-proof.json` records the normal unavailable path and
`local-offline-proof.json` records the fresh offline path, with exact commands,
exits and source hashes. Neither is image evidence.

Focused Node mesh/evidence tests: 16/16 pass. Existing scanner tests: 5/5 pass.
`bash ops/image/check.sh`: context 7/7, manifest 15/15, boundary 3/3 and operator
boundary pass; then exits 1 at Docker build (permission denied; context writer
also gets BrokenPipe). This is not a foundation image pass.

Development failure retained: the first offline attempt exited 1 before fixture
startup because driver SDK dependencies were not yet installed. Installing driver
and preparing the local SDK fixed setup; no acceptance assertion was weakened.
