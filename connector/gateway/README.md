# Multi-owner CraftMax gateway

The gateway owns one adapter connection and exposes only each linked owner's
helpers to that owner's AIDE workspace. It uses the pinned AIDE SDK 0.7.0;
Node 24+ is required to run the gateway. Importing it starts no listeners or
connections. Run `node connector/gateway/gateway.mjs` from source or the installed
`craftmax-gateway` bin from a release package.

## Host configuration

Set these explicitly in the service environment (never put credentials in argv):

- `CRAFTMAX_ADAPTER_DIR`: adapter data directory, containing `adapter.token`,
  `player-key` and `classes.yml`. Default: `../plugins/CraftmaxAdapter` relative
  to this module. Player identity is the adapter's HMAC of the offline UUID.
- `CRAFTMAX_ADAPTER_URL`: default `ws://127.0.0.1:25680`. Remote adapters require WSS.
- `CRAFTMAX_SERVER_NAME`: default `minecraft-api`.
- `SOFTMAX_API`: default `https://softmax.com/api/observatory`.
- `CRAFTMAX_LISTEN`: default `0.0.0.0:25681`; place the linking endpoint behind TLS.
- `CRAFTMAX_LINKS`: private persistent links file (default `links.json` beside
  the module). Its parent must already exist. Writes are atomic with mode 0600.
- `CRAFTMAX_TEXT_LEDGER`: persistent private text ledger directory (default
  `text-ledger` beside the module). Keep this across restarts and package upgrades.

For installations in a read-only package directory, set persistent paths
outside `node_modules` and set the adapter directory to an absolute path.
`PUT /v1/link` takes an OAuth bearer and `{ "player": "MinecraftName" }`.
Softmax verifies the account/workspace before anything is stored. `DELETE` on
the same endpoint verifies the bearer before unlinking that account.
`GET /healthz` reports connection counts, never credentials.

Required invariant: every outgoing cogent reply goes through Connector's text
filter and receipt path; unknown player classes are minor, never adult. No
uncertain action is replayed. The [cogent guide](../../docs/cogent-guide.md) is
checked against the app's exported operational guidance.

## Traces

Set `CRAFTMAX_WIRE_LOG` to a writable private path to keep the redacted adapter
wire log. To ship it, configure `TRACES_BASE_URL`, `IDENTITY_ISSUER`, and the
`TRACES_SERVICE_*` credential with `traces:ingest` for `craftmax` and the AIDE
episode app (usually `aide`).

When a player's AIDE connection has a valid hello episode, the gateway records
that episode with the player's actions and owner-scoped adapter events. Each
receipt or matched task progress event carries the episode recorded for its
action, including after a relay reconnect. Connection setup, body announcements,
unknown task progress, and events without an
established owner episode use the standalone `craftmax` trace. The gateway
journals shipping failures and keeps each prior log as a `.prev-*` archive.
The cursor moves with the archive. To retry a failed startup flush, run this
from the installed package's consumer directory with the service environment:

```sh
node --input-type=module -e '
  import { WireLogTracesShipper } from "craftmax-connector/traces-shipper"
  const shipper = new WireLogTracesShipper({ wireLogPath: process.argv[1] })
  if (!shipper.enabled) throw Error("Traces service credentials are required")
  console.log(await shipper.shipOnce())
' "$ARCHIVE_PATH"
```

## Release package

`node scripts/pack-connector.mjs --out /absolute/output --version 1.2.3` builds
`craftmax-connector-1.2.3.tgz` and its `.sha256`. Validate the checksum before
installing. The GitHub release workflow builds these alongside the adapter;
`workflow_dispatch` with `dry_run: true` tests the selected workflow branch and
retains assets without publishing. Production release builds use the version tag.

The package preserves connector, driver/src, spec, SDK and the text filter's
used minds modules. The local SDK is materialized and bundled: there are no
sibling checkout dependencies, consumer prepare steps or manually created links.
No public npm publication is performed.

Imported from coworld-minecraft-api commit
`5d9b89d8fafda5fd522e05917fcb3bdbae10fafb`; gateway and cogent tests were retained.
