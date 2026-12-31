# @softmax/craftmax-client

Node 22+ ESM client for CraftMax's v0.1 adapter protocol. Runtime dependencies:
`ws` and `ajv` only. No game client, Minecraft data, model provider, or build step
is needed by an installed consumer. This package is publishable; repository work
does not itself publish a release to npm.

Install: `npm install @softmax/craftmax-client`. TypeScript users also need their
usual development dependencies: `typescript` and `@types/node` (Node 22).

## Typed quickstart (20 lines)

Set `MC_HOST`, `ADAPTER_PORT`, and `ADAPTER_TOKEN_FILE` for your adapter, or pass
`{url, token}` directly to Connector. Keep tokens out of argv and source control.

```ts
import { AgentSession, Connector, endpointConfig } from '@softmax/craftmax-client';
import type { OpResult } from '@softmax/craftmax-client';
const connector = new Connector({ ...endpointConfig(), pace: true });
const session = await new AgentSession(connector).connect();
try {
  await session.events({ op: 'body.appeared', wait_s: 10 });
  const body = session.body(); // Requires exactly one available helper.
  const result: OpResult<'mc.query'> = await session.act(
    'mc.query', body, { what: 'inventory' },
  );
  if (result.status === 'done') {
    console.log(result.evidence.inventory);
  } else {
    console.error(result.status, result.code);
  }
  const page = await session.events({ cursor: 0, op: 'mc.state' });
  console.log(page.cursor, page.truncated);
} finally {
  session.close();
}
```

`Connector.connect()` returns the typed hello/limits; `act()` returns a JSON-RPC
response and `AgentSession.act()` returns its result, throwing on protocol errors.
Check non-`done` results: refusal is normal, not success. Action names, args,
operation-specific done evidence, events and approved menu labels use generated
`protocol.d.ts` from `spec/v0.1/`. Numeric bounds still require runtime validation.

The SDK requests `owner_snapshot_v1` by default. Read `hello.extensions` for
the negotiated extension. An adapter that answers the extended hello with
`bad_args` gets one plain hello retry on the same socket. Pass
`connect({extensions: []})` to start with a plain hello.

The session retains the latest 1,000 events by default. Reuse page cursors and
check `truncated`. It never reconnects or resends work; create a new Connector
and AgentSession after disconnect. WebSocket, WSS and bounded NDJSON/TLS framing
are supported; TLS always verifies peers. WebSocket/WSS opening has a 10-second
handshake deadline, separate from the hello request timeout and the one-second
close handshake bound. A stalled upgrade rejects with `WireError` and aborts the
pending socket; it sends no hello and does not retry. Explicit close while opening
still cancels the connection. Success and cancellation clear the opening deadline.
`endpointConfig` accepts the same
host/port/token-file/TLS environment configuration as the reference driver.

### Unread connector inbox

A direct `Connector` must drain notifications with `next()` (or use
`AgentSession`, which pumps them). The unread inbox has a fixed aggregate budget:
**1,024 messages and 8,388,608 UTF-8 wire bytes**, including JSON whitespace.
Both ceilings apply to notifications and unmatched, duplicate or late receipts;
consuming a message releases its budget. This is separate from the one-MiB
per-frame transport limit, the settled-operation lookup window and session event
history. It bounds retained wire payload, not an exact JavaScript heap size.

The first frame that would exceed either ceiling triggers a terminal `WireError`
whose message begins `adapter inbox overflow`, in strict and non-strict mode.
Ingress is fenced before transport close is initiated. The unusable inbox is
cleared, and pending reads, actions and paced admissions reject promptly, without
waiting for a close event. Later frames are ignored and later reads/actions fail;
no receipt is silently dropped while continuing the session, no successful result
is manufactured, and no uncertain action is reconnected or replayed. Reconcile
uncertain actions against fresh state before issuing new work in a new session.
Below the limit, `next()` still removes only the first predicate match, preserving
other messages in order; `AgentSession` cursors and `truncated` are unchanged.

## Text and trusted hosts

The thin package intentionally has no owner policy, durable text ledger, mind
hosts, or trusted semantic producers. All text operations (`mc.reply`,
`menu.open`, `villager.say`, `villager.say_local`) fail closed with
`text_suppressed` without a host specialization, including raw/request routes.
The reference driver subclasses the SDK with its mandatory OwnerTextGate and
TextAuthority; it does not replace validation, pacing, single-session or receipt
custody. `createTextGate` and `ingest` are trusted JavaScript host extension seams,
not model/tool inputs or an authorization sandbox. Server moderation and
permissions remain mandatory for every client.

## Repository development

Run `npm --prefix sdk/js ci`, `npm --prefix sdk/js test` and
`npm --prefix sdk/js run typecheck`. `prepare` stages schemas and generates
protocol types directly from the repository contract using the zero-dependency
generator; `npm --prefix sdk/js run gen:declarations` refreshes checked-in public
API declarations after changing source JSDoc. Tests verify declaration freshness
and install the actual tarball in an isolated consumer with production dependencies
only. `npm --prefix driver ci` packs the local SDK (install-links is enabled);
the standalone conformance archive includes the same SDK under driver/vendor/.
Tests run serially because npm pack invokes prepare, replacing staged schemas;
package preparation must not race socket tests importing/reading those assets.
