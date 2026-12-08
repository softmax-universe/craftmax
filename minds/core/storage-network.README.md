# Owner collective storage network

`core/owner-team.js` exports `initialStorageMemory`, `storageStep`, and
`storageDispatchable` for a separate opt-in owner storage collective. Accounting
lives in `core/storage-accounting.js`, re-exported by `memory/storage-network.js`
so all executable imports stay in core's enforced purity census. Like the existing basement/wall collective,
this is a pure JSON reference seam, not a production host or an adapter change.
Legacy executors and recordings are unchanged.

Required invariants

- One serialized owner memory admits all active/queued supply requests atomically.
  A supply is `{item,count}`; the owner-wide reservation is the outstanding source
  quantity, not cargo already confirmed taken. Completion/cancel/park/revocation
  releases it. At most 128 unique jobs, 16 materials/job, 8 bodies, and 16 source
  plus 16 destination chests are admitted per instance. IDs cannot be reused.
- The authenticated host supplies immutable owner, session, claim/custody revisions,
  claim box, members `{body,owner,inventoryStacks,ops}`, source/destination
  `{pos:{x,y,z},slots:27|54}` lists and authoritative per-item `stackLimits`
  (1/16/64). These are never model/world text. Chest sizes and stack limits are
  not inferable from the current wire's occupied slots. Unknown materials are
  conservatively validated as singleton stacks and cannot be requested.
- Coordinates are scoped to ONE plot/world/endpoint. Source and destination
  inventories must be physically distinct (including double-chest aliases), with
  exclusive host-enforced custody for the entire collective, including disconnects.
  The host must not run the legacy build/basement executor or another collective
  against these chests/bodies concurrently. Claim/lock/reach checks remain ordinary
  adapter checks on every `mc.*` action; this seam grants no authority.
- Only a matching body/session/correlation `container_viewed` result populates the
  coordinate-keyed index. The sole stored observation is `{slot,item,count}`;
  raw sign/label/name/evidence strings never enter memory or any model prompt.
  Duplicate slots, bad counts and out-of-capacity slots fail closed. Routing uses
  observed source totals and free/partially filled destination stacks, in configured
  order, and always approaches a chest before access. Material-only partial-stack
  room is provisional: on `container_full`, fresh inventory and all chest views
  must confirm zero effect before excluding that item/destination for the job and
  trying another chest. Component identities never enter the index. Walking route/reach refusals
  park safely; no new walking planner is supplied.
- Concurrent/queued jobs reserve independently, but physical transfers are
  deliberately serialized across the network. All chests and the assigned body's
  FULL inventory are re-read before each next mutation. This makes snapshots
  attributable without inventing distributed snapshot atomicity. The body starts
  empty; a bounded stack is taken and fully stored before another take.
- A fixed per-job baseline precedes the first mutation. Each item's transfer ledger
  records `intendedCount`, `confirmedTaken`, `confirmedStored`. Current source loss
  must equal destination gain plus current cargo, with monotone counts bounded by
  the intended quantity. The only allowed change since the last scan is at the
  dispatched coordinate, within the dispatched count; a received successful receipt
  must agree exactly. Receipt counts and observed deltas are NEVER added together.
- On disconnect/timeout, discard pending dispatch, retain reservations/baseline/
  mutation/ledger, and accept no work. A trusted reconnect supplies a fresh unused
  session with identical claim/custody revisions. Acknowledged per-body `mc.stop`
  barriers must precede fresh inventory queries and every container view. Lost
  receipts may represent zero, partial or full effects: only fresh conserved
  holdings determine the remainder. Old sessions, old receipts and altered queued
  actions cannot acquire authority. Push `mc.state` is diagnostic, not a freshness
  shortcut; the correlated inventory query observes the same full inventory.
- Cancellation/parking of a queued job releases only its reservation. Cancellation
  of active work, revocation, failed stop, changed custody, impossible observations,
  shortage or exhausted capacity halts the whole executor and releases outstanding
  promises. Cargo is preserved; halted instances cannot be restarted or assigned new
  work. Disconnect also retires all halted-session Stop dispatch authority without
  reopening terminal work or erasing its custody journal. Do not interpret released promises as safe physical access while stop is
  outstanding. A human/host must reconcile cargo and establish new exclusive
  custody before creating another instance.
- Persist the entire JSON memory before dispatch and serialize event ingestion;
  check `storageDispatchable(action,memory)` at the last hop, comparing full action
  shape. Transport stop/control delivery is out-of-band. The seam provides neither
  a durable writer nor production custody leases (the separate #296 dependency).
  Pure restoration tests are not SIGKILL or physical Paper proof.

Suggested mechanism

1. Initialize with the trusted context above. Stamp EVERY event with trusted
   `{owner,session}` and physical receipts additionally with `{body,correlation_id}`.
2. `storage.refresh {}` navigates/views all configured chests; wait for `ready`.
3. `storage.admit {id,body,supplies:[{item,count}]}` atomically queues a job only if
   all supplies fit the unreserved stock. Inspect memory to distinguish refusal.
4. `storage.run {}` selects the first queued job when ready; wire resulting ordinary
   actions through the authenticated host. A second run cannot overlap active work.
5. `storage.cancel {id}` / `storage.park {id}` release promises as described above.
   `owner.offline`, `owner.context`, `body.gone`, and `safety.kill` halt the executor.
6. On `transport.disconnected` or a correlated result code `disconnected`/
   `timed_out`, fence the old connection. Feed `storage.reconnect
   {session,claimRevision,custodyRevision}` using the old envelope session, then
   stamp subsequent events with the new session. Route all stop acknowledgements
   before continuing; do not replay the old action queue.

Verification

    node --test minds/test/storage-network.test.js
    npm --prefix minds test
    bash scripts/check.sh fast

The focused suite executes the public collective reducer against an independent
in-memory item world, including queued helpers, partial receipts, lost take/store
receipts, full-inventory reconciliation, capacity exhaustion and injection controls.
It does not claim live server, production host integration or distributed recovery.
