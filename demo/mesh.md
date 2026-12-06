# Disposable two-server border fixture

This is a reference test fixture, not the host server's mesh implementation or a production deliverable.
Two Paper 1.21.8 servers expose separate authenticated adapter connections. One
loopback-only Velocity 3.5.1-615 proxy carries the owner's vanilla connection;
`/server a` and `/server b` switch the same connection between backends.

    npm --prefix driver ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon --max-workers=2 test check jar)
    export CRAFTMAX_STATE="$HOME/.cache/craftmax/manual-mesh"
    demo/server.sh up --mesh
    eval "$(demo/server.sh env --mesh)"
    npm --prefix driver run conformance -- --suite border
    demo/server.sh down --mesh

Keep state outside version control. The suite also starts and tears down an owned
temporary mesh when no `CRAFTMAX_MESH_MANIFEST` is supplied. Do not rebuild the jar
during startup. The launcher snapshots one validated jar for both servers.
`MESH_BASE_PORT` selects seven loopback ports: base, base+10, base+15 (west MC,
RCON, adapter), base+100, base+110, base+115 (east), and base+200 (Velocity).
The default launcher base is 26665; the suite's owned fallback uses 27665
(`BORDER_BASE_PORT` override). `JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2`
and `PAPER_XMX=1G` bound reference test resource usage.

The manifest `mesh.json` contains endpoint ports and credential FILE PATHS only.
`env --mesh` emits paths, not secret values. It does not replace the ordinary
single-server environment. Both offline backends and the offline/no-forwarding
proxy MUST remain on loopback. This deliberately is not production authentication
or a deployment recommendation. The Velocity jar's pinned SHA-256 is verified
on download and cache reuse.

Required invariants

- A crossing task gets one `cancelled` / `crossing` terminal; the old endpoint
  publishes `body.departed {server: destination}` and rejects fresh actions with
  `not_here`. The receiving endpoint publishes `body.arrived {server: self}`,
  followed by `body.appeared` and state. Subsequent work is a NEW task, never
  replay of an uncertain action.
- Helper ID, approved name, owner pseudonym/data class, claim and exact serialized
  held item stack cross together. The fixture respawns an allay: its physical
  Minecraft entity UUID changes, its wire helper ID does not.
- Four border crossings in the required-action haul move 16 dirt without drops,
  duplicate bodies, or inventory changes from stale-server actions. Every check
  reads the wire and independent RCON state; the owner sees the body, equipment
  and both containers through the proxy connection.

Suggested mechanism used here

`MeshRegistry` uses a stable lock-file inode, an OS file lock and fsynced atomic
JSON replacements. Source custody changes to a pending destination record before
another server can act. Only AFTER source cancellation, entity removal and
`departed` publication does a release flag allow destination adoption. This is a
single-host disposable stand-in, not distributed consensus. Server-agnostic
custody is in `core/`; all Bukkit/entity/item serialization stays in `paper/`.
The shared 32-byte player key makes owner pseudonyms stable on both servers.

The destination consumes each pending record once. A resident registry record
is NOT an instruction to recreate an absent entity or restore old inventory.
Corrupt/unreadable custody fails closed. A crash in the narrow unreleased or
spawn/ack window may require wiping/recreating this disposable fixture; this
work does not claim crash-recovery, a production player/entity handoff, automatic
mesh discovery, server draining, credential rotation, or the host server staging acceptance.
Those are separate contracts (#41/#45 and the host server's mesh). No model is used.

`driver/src/mesh.mjs` supplies a small routing table keyed by helper ID; callers
feed schema-validated lifecycle events from their per-server connections. A late
old departure cannot erase an already observed new arrival. This is the test
driver's routing seam, not a claim that the production connector is integrated.

The border suite is in the normal repository and portable-kit catalogs. An
extracted kit needs an explicitly prepared two-server `CRAFTMAX_MESH_MANIFEST`;
it does not contain or deliver the reference servers. Main/scheduled demo CI runs
the heavy border fixture once on the WS advanced shard, never on PR smoke.
