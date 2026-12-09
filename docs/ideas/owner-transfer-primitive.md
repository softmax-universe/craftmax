---
status: in-progress
priority: medium
issue: 180
source: David authorization; optional-acts (#26); US-OWN-20
created: 2026-12-05
---

# Required owner transfer: mc.give

## Authority and contract

David authorized adding required `mc.give` directly to public `spec/v0.1/`
and the reference Paper adapter. Softmax owns this contract; no partner approval
or separately negotiated prerequisite is required. This supersedes the previous
unsupported-only deferral, not any production-server permission policy.

Arguments are exactly `{item: resource_id, count: integer 1..64}`. The recipient
is implicitly the authenticated helper owner; no recipient/player argument exists.
Successful result is `status: done`, `code: given`, evidence `{item, given}`;
`given` is the positive actual count and may be less than requested. An empty
source is `no_item`; full owner storage is `inventory_full` with no transfer.

The owner must be online, in the same world, within four blocks. Both helper and
recipient must be claimed. Helper interaction and recipient inventory protection
callbacks precede cancellation/deadline/live identity, claims, reach and complete
snapshot rechecks. A veto or changed snapshot is `failed/interrupted`; no adapter
write follows. A detached pure core plan preserves components and total counts,
then commits both inventories on the main thread with no intervening callback.
No drops or armor/offhand/cursor writes. Existing TaskRunner single-slot admission,
Stop/disconnect fencing and Session idempotent receipts apply.

## Non-goals

No foreign recipients, chest-as-owner delivery, new drop action, RCON fallback,
production custody or crash-safe cross-server inventory replication. Upstream
client act reuse does not replace server-side ownership and protection checks.

## Acceptance criteria and evidence boundary

- [x] Required schema, codes, discovery, examples and generated protocol types.
- [x] Pure component-preserving bounded transfer planning and unit tests.
- [x] Paper wiring and callback/snapshot/cancellation unit controls.
- [ ] US-OWN-20 / T-JOB-give real owner-client and authoritative inventory proof.
- [ ] Real Paper protection, Stop/disconnect/deadline and duplicate-ID controls.

Adapter and spec unit verification is separate from the parent-owned disposable
Paper run; this slice does not claim physical or production qualification.

Unit verification: `./gradlew --max-workers=2 --no-daemon --no-build-cache
--rerun-tasks test jar` passed 551 tests, zero failures/errors/skips and built the
shaded adapter and protection fixture jars. Sandbox required
`JAVA_TOOL_OPTIONS="-XX:ActiveProcessorCount=2 -javaagent:<cached byte-buddy-agent jar>"`
(native thread limits and prohibited self-attach), plus installed driver/connector
Node dependencies. `node --test driver/test/{schema,interface-shapes,names}.test.mjs`
passed 400 tests; `node driver/bin/gen-types.mjs --check` passed.
`repopt doctor . --run-probes` could not run: repoptimizer is not installed.
