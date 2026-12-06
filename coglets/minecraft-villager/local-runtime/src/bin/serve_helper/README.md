# Private native owner-helper IPC

`serve-helper WASM ROSTER SOURCE_ARCHIVE RECIPE POLICY NEW_PRIVATE_DIR`
uses inherited private pipes and `CRAFTMAX_HELPER_PARENT_TOKEN` (64 lowercase hex).
Every input is one bounded JSON line `{auth,request}`. No remote JSON service.
The parent is the trusted sole MinecraftSurface/Connector/Paper owner.

Roster input is `{player,bodies:[{body,target,class,actuator?}]}`. `class` is allay
or golem; one to three unique physical bodies, none `h_helper`. An input actuator
label is NOT authority and is replaced. Read the readiness `config`: each body
contains its freshly signed native actuator principal. Each physical route has
independent origin/executor Stores, exact helper catalog/body/target pins and
loopback authenticated peering. Its origin principal is the command-seat native
executor, not the outer Face principal. All routes share one monotonic clock;
no clock tolerance or Surface liveness widening.

Ready: `{ready:true, config, supported_commands:["menu","follow","stop","status",
"come here"], physical_actuation:true, record_hash}`. This advertises routing
capability, NOT proof that a physical effect already happened.

Operations:

- `{op:"clock"}` -> `{logical_time_us}`. Use this clock for parent deadlines.
- `{op:"heartbeat"}` -> `{idle:true,physical_actuation:false}`. Call every
  second, including while physical work is outstanding. The original
  three-second authenticated Surface liveness and 3600-wake
  bound remain unchanged. `OwnerHelper.run()` sends an authenticated, bounded
  health-only `heartbeat` every 500ms, not a fresh WASM wake; idle health never
  renews native request deadlines and stops on parent input loss. Explicit `tick`
  still runs a guest wake. The host also services health during each bounded
  admitted native wait and at its return (not extra guest wakes); a dead session
  is never revived. Pending work whose deadline elapsed fences the whole
  installation on the next operation; it is never retried or resumed.
- `{op:"command",intent:<native command-seat request>,correlation_id:<32 hex>}`.
  Request owner/executor must match ready config, body/target h_helper/owner-seat,
  catalog HELPER_PIN. Payload `{command,body}`; come here additionally requires
  `at:{x,y,z}`. Exact payload/native schemas remain authoritative. Only menu,
  follow, stop, status and come here are enabled. Work skills fail closed.
- `{op:"complete",report:<actual terminal MinecraftSurface report>}`. No caller
  supplied event/source/correlation is accepted. The bridge finds the pending
  native child, validates tuple/authority/custody, completes and peers its native
  report, uses native take_report, then delivers that released intent.report to
  the actual WASM guest with the retained original correlation.
- `{op:"shutdown"}` -> actual guest `{stopped:true,...}`.

Command/complete response:

```
{
  assigned: [<ONLY native-released executable child envelopes>],
  cancelled: [<ONLY native-delivered exact cancellation tuples>],
  completions: [{report:<native-released parent report>,correlation_id}],
  record_hash,
  physical_actuation: <assigned is nonempty>
}
```

For one completion, legacy top-level `report`/`correlation_id` are also present.
No raw guest action/proposal is returned. No parent success is returned before
an actual child receipt advances the guest (menu is local and has zero steps).

Parent orchestration:

1. Construct immutable `MinecraftSurface({binding:{type:"helper",owner:
   config.executor,executor:body.actuator,body:body.body,target:body.target},
   helperCommands:true,client:<shared connector>,now:<same clock>,current:
   <native helper custody + parent's actuator fence>,locate:...})` per body.
2. For every response, process `cancelled` by immediately invalidating/cancelling
   the exact in-flight parent-owned actuator work **before** starting newly
   assigned work. Cancellation is not a physical-stop success assertion.
3. Execute each `assigned` exactly once through the appropriate Surface. Keep
   physical waits OUTSIDE the serialized IPC lane, so heartbeat, Stop and other
   bodies remain available. Send actual returned `report` using complete.
4. Forward every `completions` entry to the Face using its correlation. Stop may
   complete an older same-body parent as failed while staging its own mc.stop;
   the Stop parent completes only after its own physical receipt. Sibling work
   is unchanged. Delivered cancellations retire active deadline/capacity entries,
   retaining native ledger rows and bounded exact-tuple tombstones. Late matching
   terminal receipts are discarded without guest/native success or a record_hash;
   foreign tuples still fail closed. Parent queued receipts recheck the actuator
   fence at serialized pipe send, not merely when the physical future resolves.
5. On EOF, timeout, process death, expired parent, authentication failure or
   onLoss, synchronously invalidate ALL parent actuator sessions before reaping
   the helper. Never reuse an old config/data generation or replay assignments.
   Parent must fence/reap physical work before graceful close too.

OwnerHelper.exchange serializes up to 32 bounded native exchanges, including
heartbeats, with one stdout consumer. It does not automatically execute Surface
work and cannot invent receipts. Do not hold this lane waiting on Paper.

Normal native admission is capped at eight pending requests per route. The
command seat reserves one extra Stop slot per selected body (three maximum);
each physical route reserves its own Stop slot, and the bridge reserves three
beyond its normal 24-child bound. A pending Stop cannot consume another slot for
the same body. These slots do not grant work or rewrite any deadline; native
catalog admission and guest replay/lifetime bounds still apply. A saturated
normal queue must not prevent Stop from reaching the guest's cancellation path.

Verification: Rust tests exercise actual signed native Stores/peering and WASM.
`runtime/helper.test.mjs` exercises the real process and MinecraftSurface with an
explicit synthetic test adapter, including Stop cancellation and foreign receipt
refusal. It is not a live Paper proof; physical acceptance belongs to the parent.
