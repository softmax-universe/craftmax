# Runtime-image targets (Part of #46)

The v1 foundation documentation below applies to the `runtime` and `verification` targets.

## Foundation

Hard part: preserve authenticated enrollment, immutable grant/custody identity and
uncertain-world-effect fences across packaging and eventually mid-job upgrades.
A persisted action receipt is NOT a persisted job or proof of resume.

## Scope

This first coherent slice packages the landed #41 binding, #42 bounded AIDE shim
and existing pure minds in a private, non-root image. `service.py` loads one
private configuration plus separately mounted per-server/per-mesh bearer files
(the frozen #45 contract, merged PR220/cc95aac7). It creates an ephemeral private
snapshot under `/run/helper` tmpfs, constructs the UNCHANGED RuntimeBinding, then
unlinks the snapshot before serving. Tokens are never build args, image config,
command-line values or durable state config. The Node child still inherits its
anonymous exact snapshot; its existing redactor protects audit logs.

The endpoint's trusted text-authority module is included explicitly. `HOME=/state`
places the shared per-owner fsynced text ledger at `/state/.craftmax-text-safety`;
keep the same private persistent `/state` mount across helpers and replacements,
never a per-container ephemeral home. No config field supplies player authority:
validated adapter observations still own class/presence/permission/click state.
Missing authority or unavailable private state fails closed.

This is the endpoint service component, NOT the full AIDE backend or durable mind
job supervisor. It does not start AIDE fixture code, select a model/provider,
pretend discovery has runtime enrollment authority, renew grants, automatically
reconnect, clear kill or replay jobs. Snapshot credentials take effect at the
next supervisor-created session. Dynamic mesh reconciliation still needs the
existing binding's explicit identity/ledger reconciliation. No the host server code, Paper,
Java, reference adapter or conformance kit is in the runtime image.

`version` prints version/interface/config metadata and exits. `provision` creates
fresh receipt custody without dialing a server. `serve` opens exactly one
UID+PID-authenticated surface session, exposes identity-free loopback liveness
and readiness, then exits on session end. Deployment SIGTERM stops effects but
does not latch operator kill; SIGUSR1 preserves the existing durable kill reflex.
The SDK's existing ledger lock remains the writer exclusion mechanism; there is
no new global lock, unsafe socket unlink or process drain requirement.

## Build and check

Stage new source files before building. `context.py` selects only allowlisted
tracked source paths. It works with classic Docker and BuildKit; it does not
rely on Dockerfile-specific ignore-file support, nor broaden the root
qualification `.dockerignore`. Untracked/ignored files, adapter/server state,
`.git`, environment files and node_modules never enter the context. Symlink
inputs fail closed. The base Node image is pinned by digest, Node dependencies
by package lock, Python dependencies by the existing hash lock. OS packages
receive current bookworm security updates; this is not a bit-for-bit rebuild
claim. Use the resulting image digest for deployment, not a mutable version tag.

    bash ops/image/check.sh
    python3 ops/image/boundary.py

`CONTAINER_ENGINE` can name an executable wrapper for rootful Docker on a pool
worker. It is not a shell command string. Default `RUNTIME_IMAGE` is
`craftmax-runtime-foundation:local`. No credential or inference access is needed.
The verification stage adds tests/fake endpoint only; the runtime target excludes
them. The check runs foundation config/service tests plus the existing actual
binding/shim tests inside a read-only, capability-free container. Private backend
integration explicitly skips unless separately provisioned. Real sockets/durable
outcomes against a synthetic endpoint are not Paper story smoke.

The final runtime entrypoint and its packaging are exercised by the same base
layers used by the verification stage. `check.sh` prints actual version metadata
and the built image ID. It also saves the actual image, creates and verifies a
digest-pinned local manifest, then loads and runs the verified ID offline. This
is content custody, NOT a publisher signature or registry digest. Default scratch
archives are deleted on exit; set `IMAGE_EVIDENCE_DIR` to a new private directory
to retain the real docker-save archive and manifest for the separate #45 scanner.
No registry publication, signing trust identity or hosted cutover is needed for
the three #46 acceptance boxes; those are separate release-time operations.

## Mesh image/log canaries (Part of #45)

`python3 ops/image/mesh-secrets.py` builds an isolated runtime image and reuses
the existing scanner for all layers/config, final files and fresh authenticated
synthetic rotation logs. See [proof contract and unavailable local evidence](../../docs/evidence/mesh/image-scan.md).
No registry publication or runtime/fleet adoption is implied. `--offline` exits 2
and does not qualify an image.

## Read-only image AND mesh-log secrecy qualification (#45)

Required invariant: qualify the exact retained docker-save archive against a
separately reviewed manifest pin and immutable image ID, and the complete fresh
owned Paper mesh capture against its separately supplied receipt pin. Both
external private generated OLD/NEW files must be the credentials used by that
capture. Never pass production or broker-vended credentials. A source archive,
synthetic endpoint, old capture, missing scanner or empty log is not acceptance.

Suggested mechanism (no model, enrollment, deployment or reconnect changes):

    python3 ops/image/qualify_secrets.py --archive /private/image/image.tar \
      --manifest /private/image/image.json --pin sha256:<approved-manifest-hash> \
      --image-id sha256:<approved-image-id> --capture /private/mesh \
      --capture-pin sha256:<approved-qualification-json-hash> \
      --old /private/old --new /private/new

The CLI is read-only: it reuses manifest verification, the all-layer exact/generic
byte scanner (including config/history and deleted lower layers), the mesh
cross-view verifier and pinned Trivy generic secret scanning. It scans wire
`events.jsonl`, audit `actions.jsonl` and `paper.log`; scanner errors fail closed.
It rejects mismatched image/canary/source/log identities, captures older than one
hour, absent inputs and files changed during scanning. Output is digest/count
metadata only; errors suppress values, snippets, subprocess output and paths.
The trusted operator's receipt pin is content custody, not cryptographic proof
that an adversarial author ran Paper. No new signing/trust system is introduced.

To collect: generate two files with `node connector/credentials.mjs issue PATH`
outside the checkout; set `CRAFTMAX_MESH_OLD`, `CRAFTMAX_MESH_NEW` and a new
`CRAFTMAX_MESH_OUT`, then run `npm --prefix connector run paper:mesh`. The owned
fixture uses those exact canaries and emits `qualification.json` only after
successful rotation, world/client checks and server shutdown. Keep raw captures,
canaries and diagnostics private. `IMAGE_EVIDENCE_DIR` retains check.sh's actual
image as described above. The operator reviews/pins both manifests separately.

CI runs `bash ops/image/qualify_check.sh`: real retained image plus fresh owned
Paper, with only `mesh-secrecy-proof.json` uploaded after success. Unit tests use
format fixtures and mocks, explicitly NOT physical acceptance. Until the actual
CI proof is inspected, #45's image-and-logs box remains unchecked. Enrollment,
certificate issuance, fleet adoption and launch qualification remain separate.

## Configuration v1 (trusted supervisor only)

One owned 0600 JSON file, <=64 KiB, no duplicate/unknown fields:

    {
      "configVersion": 1,
      "interfaceVersion": "0.1",
      "state": "/state",
      "surface": "surface:<64 lowercase hex>",
      "runtime_uid": 10001,
      "runtime_pid": 12345,
      "servers": [{"id":"server-a", "url":"wss://server.example/", "tokenFile":"/secrets/server-a"}],
      "bindings": [{"coglet":"coglet:<64 lowercase hex>", "body":"h_00000001",
                    "operations":["mc.stop"], "events":["body.appeared"]}],
      "grant_us": 60000000,
      "minIntervalMs": 100
    }

Placeholders are invalid on purpose; enrollment comes from the supervisor, never
world input. UID/PID are measured in the shared container PID namespace. Bounds:
1..128 servers/bindings, <=64 unique actions/events each, grant 1s..1h (no renewal),
minimum action interval 1..60000ms. Existing SDK/schema/authority validation still
runs. Non-loopback cleartext, URL credentials/query/fragment, inline bearer values,
non-private/oversized/FIFO/symlink credentials and other interface versions fail
before a server dial. Secret errors are generic; no traceback can echo values.
Private paths must be owned by the running UID. Credential files contain exactly
one non-whitespace bearer with optional single final newline, <=4096 bytes.

See [operator-facing installation](INSTALL.md), which deliberately names no
internal component. That document describes the safe drain-only foundation;
it does not claim active-job deployment is ready.

