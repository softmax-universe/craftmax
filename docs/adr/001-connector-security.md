# ADR-001: Connector credentials, hostile endpoints and private data

Status: accepted for the reference connector; not the host server staging or launch approval.
Date: 2026-12-05. Tracking: [#73](../ideas/connector-security-adr.md).

## Context and trust boundaries

This decision audits the code actually landed in connector-core: transport #133,
physical fault proof #157, negotiated admission #184, authenticated runtime
binding #185, and dual-Paper restart #186 (plus residency correction #203).
The one-hour soak is a separate measurement, not a security prerequisite.

the host server owns every production server, adapter, protection rule, moderation decision,
kill switch and credential. The reference Paper adapter is an internal disposable
test fixture, never a production deliverable. Nothing here installs Softmax code into
the host server's server. `adapter/core/` retains its MIT/Apache-2.0 dependency and no-Bukkit
boundary. The connector has no model call and no game-rule authority.

There are three distinct principals:

1. The trusted supervisor owns server config, helper/runtime bindings, grants,
   private state and OS process identity. Configuration is not runtime input.
2. The authenticated runtime can request only configured/granted operations for
   its bound helpers. The pinned surface protocol's AF_UNIX UID+PID check is
   runtime-to-connector IPC, NOT a replacement for the host server's network endpoint.
3. Each production adapter is a remote peer. Its data, including schemas' free-form
   evidence and strings, remains hostile even after authentication. World text
   is data, not authority or instructions.

## Credential inventory and custody

| Credential / authority | Capability and residence | Exposure and response |
| --- | --- | --- |
| Per-server bearer | Authenticate to that server; exercise only adapter-admitted helper operations. Trusted supervisor's owned 0600 config; anonymous inherited config snapshot and endpoint process memory. | Sent only in `hello` to the selected endpoint over verified WSS (WS only on literal loopback/localhost). Never argv, URL userinfo/query/fragment, audit or wire-log value. the host server revokes/rotates; close old sessions and restart with new config. Mesh issuance/rotation automation belongs to #45. |
| TLS trust / server identity | OS CA trust verifies WSS hostnames; no insecure verification option. | Supervisor allowlists destination hosts and enforces network egress. No caller-supplied URL or redirect following. mTLS/NDJSON reference fixture support is not a claim that this Connector uses those transports. |
| Runtime process identity | Supervisor-selected runtime UID/PID, private 0700 state/socket; no bearer handed to runtime. | Other local principals must not read config/state. Same-UID/root compromise is outside this isolation boundary; use separate OS identity/container, never mount the host Docker socket. |
| Surface identity, grants, action IDs and child custody tokens | Durable receipts/epoch bindings, not the host server secrets. Private state DB plus bounded inherited IPC; action binding pins server URLs, schemas and helpers. | Do not expose state/audit publicly. Grant revocation, deadlines, kill and child lifetime fence effects; no uncertain replay. A custody ID alone conveys no authority. |
| Model/provider credential | None in connector or test configuration. A future host's separately scoped credential must stay outside connector config/image. | David chooses models/providers. Tests use recorded replies only. Future model egress is not authorized by this ADR. |
| Fixture RCON and adapter token | Disposable fixture operator authority; files outside source/image inputs. | Never use the host server credentials for tests. `demo/server.sh env` is sensitive shell setup, not a log command; never publish its output. |

There is no software sandbox against a fully compromised supervisor/endpoint
process reading its own memory. A stolen bearer allows whatever the adapter
allows that bearer, not unrestricted RCON, arbitrary block writes, economy or
moderation bypass. This is why the host server's independent claim/owner/rate/moderation/kill
checks remain mandatory. An attacker may consume allowed capacity, observe
permitted private data and misuse permitted actions until revocation. Kill and
revocation must remain available outside the runtime.

## the host server-hosted egress and data minimization

In the current reference implementation the connector dials configured adapter
WSS endpoints only, plus local authenticated runtime IPC. It has no telemetry,
model endpoint, dependency download or arbitrary URL fetch in the serving path.
Dependency/scanner downloads are build/CI activities, not runtime permissions.
the host server may instead select a remotely hosted runtime: authorized event/state/chat
then crosses to that runtime. Hosting location does not change adapter authority.

If the host server hosts the future runtime, egress to a chosen model could include selected
owner instructions and game observations (including minors' chat); it must NOT
include bearer tokens, raw audit/receipt dumps, unrelated players' data or full
world prose. The host must enforce typed observation projection, per-owner
binding/data class, budgets and reply filtering before the host server moderation. Recorded
ports alone do not establish production privacy, consent, retention or provider
terms. the host server and David must settle those before enabling live egress. Restrict
network destinations and keep audit/receipts access-controlled with explicit
retention; #46 (runtime image), #45 (credential lifecycle), #44 (wire log/trace)
and #83 (runbook) own production packaging/rotation/retention operations. None
of these are replaced by a generic secret scanner.

## Hostile adapter controls

A malicious adapter can lie about state/results/capabilities, try to claim another
configured helper route, inject world text or reflect its own credential into
errors. Authentication does not make its claims true. Do not treat successful
transport receipts as independent world proof. Cross-server route ownership is
only as trustworthy as the configured adapter set; supervisor bindings/grants
still constrain runtime effects. Physical tests use independent owner/RCON views.

The read boundary now enforces, before schema diagnostics, logging or callbacks:

- 65,536 bytes per complete WebSocket message, binary refused, fatal UTF-8,
  compression disabled (including compressed bomb exposure).
- Maximum lexical JSON container depth 32 before `JSON.parse`; maximum decoded
  string/key length 16,384 UTF-16 units and 8,192 values per message before Ajv.
  Normal op/event schemas add tighter typed bounds. Invalid input is never logged.
- Per-connection ingress token bucket: 2,000 messages/second, burst 4,000,
  counting hello, results, events and ping/pong controls. No automatic pong
  amplification; over-budget disconnects before callbacks. These are local
  defensive ceilings, not the host server-negotiated action limits or fleet capacity claims.
- At most 10,000 aggregate routes (configurable by the trusted host); pending
  actions capped (default 1,000 per server), no disconnected queue, old-session
  routes removed and pending actions terminalized on any boundary failure.
- Sequence, schema, generation, deadline, route and lease/grant fences remain
  unchanged. Reconnect uses bounded jitter and never replays an uncertain act.

Limits are per configured server/process, not host-wide DDoS protection. OS CPU,
RSS, fd, disk and network quotas and a bounded configured server count remain
supervisor responsibilities. Logging is synchronous/fail-closed but can fill a
private disk; do not promise availability against a malicious peer. The finite
fuzz evidence is not a formal memory-safety proof or a 24-hour soak.

## Findings and dispositions

| Finding | Disposition / executable regression |
| --- | --- |
| F1: frame cap alone permits deep JSON, large strings and schema-error work | Fixed in `connector/security.mjs`; lexical/decoded bounds plus fatal UTF-8; socket attack tests and deterministic million-frame fuzz. |
| F2: valid event/control flood and ever-new helper IDs grow work/state | Fixed by ingress bucket, manual pong and aggregate route cap. Socket tests fence pending/routes; admission oracle explicitly provisions a finite 12k burst because it compresses synthetic time. |
| F3: credential reflection in object keys/metadata escaped log redaction; audit replacement ordering could partially redact overlapping tokens | Fixed by shared longest-first one-pass redaction of keys, values, arrays and log server IDs in both wire sink and durable endpoint audit. Raw invalid URL errors are replaced with generic config errors; URL credential locations are refused. Marker/substrings and whitespace/control-bearing credentials are rejected as bearer configs. Primitive numeric/boolean/null reflections are redacted, and any credential reconstructed by substitution causes the entire diagnostic string to be dropped. A final serialized-record check fails closed before the sink if JSON escaping/structure would reintroduce a credential. Synthetic canary tests and existing actual-child audit test cover sinks. |
| F4: dependency audit identifies cbor2 5.6.5 with PYSEC-2025-90 / PYSEC-2025-238 / PYSEC-2026-2123 | Fixed: host requirements pin 5.9.0 with regenerated universal hashes. Vendored upstream source/manifest remain byte-identical; installed dependency is an explicit security override, verified by the actual pinned upstream conformance and binding tests. npm and Python audits now gate PR CI. |
| F5: no repeatable secret/image-layer test or image scan CI | Fixed: `scripts/check.sh secrets IMAGE.tar`, all-layer/config scanner with lower-layer-deletion negative control, generic Trivy source/image scans, and qualification image scanning in the existing heavy CI job. `.dockerignore` restricts root build inputs; kit qualification retains its existing explicit git-archive context. |
| F6: qualification image scan reports 5,372 package/advisory occurrences (2,979 unique IDs) | Filed as [idea #212](../ideas/qualification-image-hardening.md), separate design PR #213. Secret findings block now; vulnerability inventory is reported, not hidden or called production-safe. Classification, minimized/pinned bases and an explicit vulnerability budget belong to that follow-up. |

Production runtime image, live-model privacy approval, automated the host server credential
issuance, fleet resource quotas and operational retention are existing separate
ideas #46/#45/#44/#83, not claims of this ADR. The only current image is an
internal qualification fixture: it is scanned locally and in its heavy CI lane,
not shipped to the host server. Its OS/dependency vulnerability inventory is recorded, not
silently represented as zero or as production-hardening approval.

## Verification and consequences

See [commands, captures and limits](../evidence/connector-security/README.md).
The million malformed frames exercise the exact production decoder/schema
function in-process under a fixed 128MiB heap; separate actual WebSocket attacks
exercise teardown, route and pending cleanup. This deliberately avoids a million
reconnects obscuring decoder memory behavior. Frame categories and all ten
post-GC memory checkpoints are retained. No model/provider credentials are used.

`T-BOUNDARY-secrets` checks actual authenticated canary traffic and detached wire
logs, the actual child audit in runtime tests, scanner negative controls and every
saved image layer/config, not merely a flattened rootfs. The generic scanner
cannot prove that no arbitrary encoded secret exists; exact known-token
redaction and build-time credential exclusion are the primary controls. No
production secrets are inserted into source or images for testing. Secret scan
reports expose only counts/IDs, never matched values/source snippets. The raw
network must carry the bearer during encrypted authentication; a redacted wire
log is not a packet capture and does not claim otherwise.
