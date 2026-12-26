# Private helper service: installation foundation

The first section describes the endpoint-service foundation, not a turnkey
helper-job service. Do not put active player jobs on that target. The separate
live-job image is described below; it remains drain-only. Mid-job replacement,
signed release distribution and hosted deployment are not qualified.
No server plugin or game server is included or installed.

## Required invariants

- Use the same approved image digest for hosted and operator-run placements.
  Keep the image private. This slice builds locally; no registry release exists.
- An operator-approved supervisor supplies the configuration, enrolled process
  identity and fixed helper permissions. That supervisor is not included yet.
  That peer owns the listening control socket and must share the
  service's process namespace. Neither a claimed helper
  identity nor a mounted socket is authentication by itself.
- The service runs as UID/GID 10001, without root or Linux capabilities.
  Supply an owned mode-0600 configuration, separately mounted mode-0600 bearer
  files, and an owned mode-0700 durable state directory. Configuration contains
  credential paths, never credential values. Mount configuration/credentials
  read-only; keep state outside the image. Do not copy credentials into builds.
- Every non-loopback server connection requires verified TLS. There is no
  insecure-certificate override or bundled model. No model/provider is selected.
- Preserve the entire durable state directory, including its ledger, binding pin
  and kill latch. Do not delete a lock to bypass another writer. Permission
  or enrollment changes require explicit reconciliation, not silent reuse.

## Local archive verification (no registry or signing identity required)

The local qualification produces a private image archive and a small manifest.
The manifest records the whole archive hash, immutable local image ID, config
digest, release version, interface version and scope. Classic Docker uses its
config digest as the local ID; the containerd store uses the OCI image manifest
digest. Verification checks that descriptor chain when present. Use a compatible
engine that can load and resolve the returned ID; never fall back to a tag.
It is a content pin, NOT a publisher
signature. A local image ID is NOT a registry-manifest digest; never put it after
`registry.example/helper@` and assume a registry can serve it.

On the build machine, after the image checks pass, in a private directory outside
the checkout (`TOOLS` is the absolute path to the reviewed checkout's tools):

    umask 077
    TOOLS='/path/to/private-checkout/ops/image'
    IMAGE_ID="$(docker image inspect helper-reviewed:local --format '{{.Id}}')"
    docker save "$IMAGE_ID" > image.tar
    python3 "$TOOLS/manifest.py" create --archive image.tar --manifest image.json

`helper-reviewed:local` names the reviewed local build, not a supplied default.
The last command prints `sha256:<manifest-pin>`. An authorized release reviewer
approves that pin through a separate trusted channel. Do not take a pin supplied
beside an untrusted download as approval. Keep the approved archive and manifest
immutable in an operator-owned directory. Do not verify while another process can
replace or modify either file. No token or configuration belongs in the archive.

On either placement, use the reviewed tools and separately approved pin (not a
value guessed here):

    PIN='sha256:<approved-manifest-pin>'
    IMAGE="$(python3 "$TOOLS/manifest.py" verify --archive image.tar --manifest image.json --pin "$PIN")" &&
      docker load --input image.tar

Run `docker load` only if verification exits zero. It checks the approved manifest
bytes, the entire archive, exactly one image, content-addressed config, non-root
user and version metadata without extracting paths or executing the image.
Stop on any error. Use the returned immutable local `IMAGE` ID for deployment;
never replace it with the archive's mutable tag. Both placements use the same
approved archive and local ID. This qualifies local distribution integrity, not
publisher identity, registry publication, hosted cutover or complete job service.

## Suggested mechanism

The approved supervisor first supplies `/srv/helper/config.json`, credential
files below `/srv/helper/secrets/`, `/srv/helper/state/` and the control socket
directory `/srv/helper/control/`, with the ownership and permissions above. All paths inside that file must be absolute container
paths. Enrollment refers to the peer's UID/PID as visible in the shared process
namespace. Start that peer and let its socket listen before starting the service.

For a future registry release, set IMAGE to its separately verified registry
digest below. For a qualified local archive use the verified local IMAGE from
above instead. Do not substitute an unreviewed tag. No registry digest is published
by this foundation. Deployment parameters (not an executable default):

    IMAGE='registry.example/helper@sha256:<approved-digest>'
    docker run --rm --read-only --user 10001:10001 --cap-drop ALL \
      --security-opt no-new-privileges \
      --tmpfs /tmp:rw,noexec,nosuid,mode=1777 \
      --tmpfs /run/helper:rw,noexec,nosuid,uid=10001,gid=10001,mode=0700 \
      -v /srv/helper/config.json:/config/service.json:ro \
      -v /srv/helper/secrets:/secrets:ro \
      -v /srv/helper/state:/state \
      -v /srv/helper/control:/run/control \
      "$IMAGE" provision --config /config/service.json

Provision only ONCE under a new identity/state. Reprovisioning an existing state
fails closed. For the supervised session, use the same parameters without
`--rm`, with `--name helper-endpoint` and
`--pid=container:<supervisor-container>`, and replace `provision` with `serve`.
Do not enable an automatic restart policy: one launch serves one authenticated
session. The supervisor owns a fresh launch and updated enrollment after exit.
The default image command prints version metadata and exits; it does not start
work with guessed configuration.

Health is loopback-only on port 8080 in the service container. `/live` reports
process liveness; `/ready` returns 503 until authenticated permissions and a
current helper route exist. Readiness is not proof of a completed job or of fleet
capacity. Do not publish this port or the local control socket to the internet.

    docker exec helper-endpoint python3 -c       "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8080/ready', timeout=1).status)"

## Stop, update and rollback

A normal container stop closes endpoint effects and exits; it does not authorize
replaying an uncertain action. A local USR1 signal is a persistent operator kill,
not an update request. It remains latched across restarts. There is no remote
reset operation in this image. To clear the latch, stop the service and run its
command again with `reset` in place of `serve`, with the same config and state.

Until the job-resume proof lands, stop admission and allow jobs to finish before
an update. Verify the predecessor exited, retain the complete state directory,
then let the supervisor enroll a fresh peer and start the approved replacement
digest. Do not mutate helper/server bindings to make an old state open. Apply
the same procedure to rollback; incompatible state requires explicit recovery.
No database migration or arbitrary-version downgrade is qualified here.
Version 1 state is refused, including a killed one. Reconcile its receipts and
the reason for any kill, keep it, and provision a new, empty state directory.

Do not claim this drain-only foundation proves lossless mid-job upgrades. Obtain
passing complete-service story/upgrade qualification before enabling player jobs.
Registry publication, publisher signing and hosted cutover are separate release
work; they are not prerequisites to the local archive or document boundary check.

## Document qualification

    python3 ops/image/boundary.py
    python3 -m unittest discover -s ops/image -p test_boundary.py -v

The first command must report six forbidden terms and zero matches. The tests
also prove that adding any forbidden term (including uppercase) fails and a
missing document is not a pass. This qualifies the document vocabulary only,
not complete-service execution or mid-job replacement. Those require their own
physical evidence; the foundation checks cannot substitute for them.
