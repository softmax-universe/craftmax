# Offline conformance qualification (internal fixture)

Run on Linux with Docker, Node 22+ and git:

    demo/kit.sh --selftest
    # Or choose a new output directory:
    demo/kit.sh --selftest /absolute/private/reports

The default output is `dist/kit-qualification`. Existing output directories are
refused. The operator running this command accepts the disposable Paper EULA,
as with `demo/server.sh up`. Allow about 20–30 minutes cold; dependencies, the
pinned JDK and Paper assets download at image build time. Qualification execution
has no non-loopback networking (`docker create --network none`), only a fresh output-directory mount,
no Docker socket, no host services and no credentials from the host environment.
The runtime checks interface flags, IPv4/IPv6 addresses and all routing tables,
then requires a failed external connection before tests. Kernel fallback tunnel
devices may exist, but must be down, unaddressed and unrouted; only loopback may
be usable. The workload still drops all capabilities (including NET_ADMIN).

CI partitions the complete catalog into six groups in `demo/kit-shards.mjs`,
with independent reference and mutant jobs (20 minutes each, fail-fast disabled).
Set `CRAFTMAX_KIT_GROUP=core CRAFTMAX_KIT_VARIANT=reference` to exercise one shard.
Only the border group boots the additional mesh; every variant still runs every
check. `kit-qualification` downloads all twelve shard artifacts and rechecks exact
inventory, archive manifest, selected checks, exits and the sole permitted mutant
failure before producing the full verdict. Missing or incomplete shards fail.
The default local command still runs both complete variants sequentially.
Reports checkpoint after every suite into the mounted output; failed/cancelled
jobs upload completed progress, not a fabricated final verdict. Independent image
builds retain their own jar hashes; archive payload/revision must match across shards.

The image build context is explicit: tracked adapter/spec source, selected demo
launchers, and the built archive. Adapter/spec source comes from HEAD: commit
those changes before qualification. No `.git`, local server state, secrets,
`node_modules`, minds or evals enter that context. The final runtime stage keeps
only extracted kit files/dependencies, JDK/Paper asset caches and the separate
reference fixture. Each run generates a new world and new local credentials;
only download/remapping caches are reused, never a warmed test world.

The internal fixture also supplies `CRAFTMAX_MESH_MANIFEST` for the border suite:
two fresh loopback Paper servers and Velocity, using the same variant jar. Their
launchers, proxy assets, worlds and credentials stay outside the partner archive.
Velocity is acquired at image build time; all three servers run with networking
disabled except loopback. Mesh Paper and Velocity logs are retained per variant.

The first adapter is built unchanged. The second is a distinct jar built from
the same source with exactly the unsupported-version rejection guard disabled.
There is no production flag or altered kit check. The script runs every listed
check against each, in independent world/state directories. Both runs execute
only `/kit/driver/kit/run.mjs` from the archive, with explicit operator config
and absolute fixture restart commands. The helper interface stays loopback.

`kit-selftest-verify.mjs` requires full inventory/check-name equality, no skipped
checks, a passing reference run/exit 0, mutant exit 1, exactly one failed
connection check (unsupported version), every other suite passing, and captured
hello wire evidence. Missing reports, setup failure or an extra failed suite
fail qualification, not a synthetic green report. Regression fixtures exercise
this verifier separately; they are not the live qualification evidence.

Outputs: each adapter run has JUnit, self-contained HTML and JSON reports;
`checks.jsonl`, exit statuses and `qualification.json` capture complete coverage.
Paper logs are internal troubleshooting evidence, not part of the partner kit.
The transient container and its tagged image are deleted even on failure.
Docker may retain build cache; manage that with normal Docker retention policy.

The reference adapter and this harness never enter the partner tarball. The
archive remains spec/driver-only and no model, provider or hosted service is
used. Passing this fixture does not certify an arbitrary adapter or authorize
delivery to the host server. Full qualification runs in demo CI on main/schedule/dispatch,
not the fast PR smoke. PR CI still checks real extracted connection behavior.
