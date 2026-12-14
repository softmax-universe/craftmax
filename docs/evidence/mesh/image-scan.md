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

## Local evidence, 2026-12-14

This worker has Docker but `docker info` exits 1: daemon socket permission denied.
`sudo -n docker info` also exits 1 because no-new-privileges prevents elevation.
No permission/host changes were attempted. The image acceptance box stays OPEN.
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
