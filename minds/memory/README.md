# Helper plain-file memory (host side)

`HelperMemory` and `HelperRuntime` live outside the pure `minds/core/` boundary.
They use Node 22 filesystem APIs; no provider/model is selected. This is a local
host library with offline crash tests and a disposable Paper storage acceptance
test, not a production connector or service.

## Files and commit protocol

A helper's directory name is the base64url encoding of its exact UTF-8 helper ID
(maximum 128 bytes). The root is host-owned/private, not a world-controlled path.
Only one runtime/writer may own a helper directory. Serialize the whole awaited
`drain`, place/preference updates and accepted events, not just `save` calls.
The runtime rejects concurrent writes during its own drain; multiple processes
or runtime instances require host ownership fencing before opening the directory.

Each directory contains a small `CURRENT` JSON file naming a generation, and
plain `job.json`, `places.json`, `notes.json` in that generation:

    <root>/<encoded-helper-id>/CURRENT
    <root>/<encoded-helper-id>/g-<uuid>/job.json
    <root>/<encoded-helper-id>/g-<uuid>/places.json
    <root>/<encoded-helper-id>/g-<uuid>/notes.json

`job.json` holds the version, helper ID, complete controller state (including the
cursor, predictions, bans, consumed IDs, sequence and stop/model barriers), and
the pending action outbox. `places.json` maps owner-grounded names to integer
positions. `notes.json` is an oldest-first bounded list of typed game preferences
(material and reply style), not chat text. Inputs are trusted, already authorized
owner operations. This library does not authorize players or interpret chat.

Every step writes a new generation, fsyncs its three files and directory, then
atomically renames a flushed temporary pointer onto `CURRENT` and fsyncs the
helper directory. Readers select one complete generation, never three unrelated
file revisions. An interrupted generation is ignored. The next save removes
orphaned generations and retains only the committed and previous generations.
POSIX local filesystem rename/fsync semantics are required; network/object stores
are not supported. Corrupt/oversized committed files fail closed, never silently
reset a job. Crash evidence covers process SIGKILL, not disk/power-failure testing.

Per-generation file limits (serialized UTF-8 including newline) are 256 KiB for
job, 16 KiB for places and 4 KiB for notes. Notes evict oldest entries. Job/place
overflow rejects the write, keeping the previous checkpoint. Diagnostic history
and observations are not retained. Raw player entities, result notes and stuck
text are discarded; receipt evidence keeps only coordinates/block identifiers.
There is no transcript/player-profile API. Safety bans and consumed job IDs are
not silently evicted: new jobs fail admission once retained core state exceeds
32 KiB, reserving the remaining capacity for a bounded job, receipt and replan.
Job IDs are bounded tokens, materials are namespaced identifiers up to 128 chars,
and the existing core caps model plans at 16 actions. Host lifecycle/archival
policy when admission fills is separate from this storage primitive.

## Structured failure reflections

Required invariant: lessons are bounded numeric/enumerated game facts, never
sign/chat prose, raw receipt notes, player identities or model explanations.
They are hints, not authority, safety bans, or permission to retry a failed act.

`HelperRuntime.accept` and `drain` project correlated `mc.result` failures and
`mc.stuck` for `mc.goto`/`mc.dig`/`mc.place`. Coordinates come from the bound
outgoing action, never arbitrary receipt evidence. Closed codes `no_path`,
`out_of_reach`, `no_support` map to fixed constraints `route_requires_clearance`,
`target_requires_visible_reach`, `placement_requires_support`. A goto `mc.stuck`
uses the route-clearance hint without retaining its explanation.

`job.json.reflections` is optional for backward compatibility. Each entry is
`{pos:{x,y,z},code,constraint,occurrences,authorId,visibility}`. At most 16 most-recent target/code/scope
entries and 4096 serialized bytes; counts saturate at 255. New target/code
entries evict oldest hints only, never controller bans or consumed IDs. The first
occurrence is a counter; `failureLessons(snapshot, {readerId})` returns only readable counts >=2 for
explicit host planning projection. No routine reply prompt gains these facts.
The default reducer still refuses banned actions: reflections do not reset bans
or create automatic retries. Duplicate/stale receipts do not count again.

Suggested mechanism: import `failureLessons` from `minds/memory/index.js` when
constructing a separately authorized planner context. Save/load positively
project every reflection field; extra host-supplied fields cannot become prose.
Reflection and receipt/controller/outbox state publish in the same generation;
no new writer or file transaction is introduced. Existing single-writer custody
and remote receipt deduplication requirements below still apply.

Verification: `node --test minds/test/failure-reflections.test.js` covers bounded
counts/eviction, malformed evidence, correlation/duplicate rejection, disk reopen,
helper isolation and scanning committed generations for injected world text.
This is offline memory proof, not new physical navigation acceptance.

## Scoped fact privacy

Required invariant: `owner_private` facts are readable only by their `authorId`,
never by delegates, co-owners or anonymous/ambient turns. Places, typed preferences
and failure reflections carry explicit `authorId` (`p_*`) and `visibility` tags.
Missing/malformed visibility defaults to `owner_private`. Legacy missing/malformed
authors normalize to `null` and are unreadable to everyone; never infer an author
from the current owner on reopen. New explicit writes require a valid author.

Suggested mechanism: use `runtime.readMemory({readerId})` or
`memoryForReader(snapshot, {readerId, plotIds, villageIds})` for model grounding,
status replies and listings. These return only positively projected facts, never
controller state or outboxes. `snapshot()`/`HelperMemory.load()` remain trusted
host checkpoint APIs, NOT reader-facing APIs. Do not pass checkpoints to prompts.
`promptInput.named_places` without tags remains trusted turn-local host grounding;
read all persisted/legacy facts through `memoryForReader` first. Tagged entries
also check `readerId` before prompt projection strips their metadata.

`rememberPlace`, `rememberInstruction` and `rememberPreference` accept an optional
last metadata argument overriding the constructor's `authorId`. Explicit sharing
requires `visibility:'plot_shared', plotId` or `visibility:'village_public', villageId`;
scope IDs are bounded opaque identifiers. The author can read their own facts;
other readers must have that exact scope in host-authenticated `plotIds` or
`villageIds`. Incomplete shared metadata becomes private. No model reply, chat
claim or delegate flag supplies identity/membership/sharing authority.

`StorageSession` binds authors/readers to its authenticated `p_*` owner and filters
before model dispatch. `storageRequest(event, snapshot, reader)` also filters at
its prompt boundary. Named-place runtime job grounding requires an explicit
`accept(event, {readerId})`; it never falls back to the author configured for writes.
Failure hints bind to the admitted job's reader, surviving reopen without accepting
receipt-supplied identities. Consolidation keeps author/visibility/scope distinct,
and byte eviction cannot promote a private hint. Controller recovery state stays
host-private and is not itself a shareable fact store.

Verification: `node --test minds/test/scoped-memory-privacy.test.js` covers private,
shared, delegate, anonymous and malformed metadata reads, actual prompt projection,
disk sanitization and storage dispatch refusal. This introduces no delegation
authority, production membership service or general text memories.

## Host use and crash recovery

    const runtime = new HelperRuntime(dataRoot, helperId, {authorId: owner});
    runtime.rememberPlace('storage', pointedPosition);
    runtime.rememberPreference('reply-style', 'brief');
    runtime.accept(groundedJobStart, {readerId: owner});
    await runtime.drain(deliver);

Import from `minds/memory/index.js`. A grounded move-block job may use
`params.to: 'storage'`; the host resolves it from persistent places before calling
the unchanged pure reducer. Unknown places fail rather than guessing. Calling
`rememberPlace` models the memory effect of “that's my storage chest”; it is not
a chat parser. For authenticated chat use `StorageSession` from `storage.js`:

    const session = new StorageSession(root, body, owner, {claim, capabilities: ['haul']});
    await session.accept(ownerInstruction(validatedHeardFrame, stableReceiptId), recordedPort);
    await session.runtime.drain(deliver);

The bounded phrases are “that's my <name> chest” and “put it in <name>”. Point at
the destination while naming it, and at the source chest while requesting haul.
Names are 1–48 lowercase ASCII letters/digits/underscore/hyphen, starting with a
letter; inputs are case-insensitive. This composes #54 owner normalization/typed
prompt projection with a separate bounded storage schema and shipped #50 haul,
not general natural-language grounding. No existing instruction recordings change.
Only the checked alias/coordinates and opaque bounded instruction IDs persist;
model requests and chat are ephemeral. Missing recordings remain fatal.
Remember IDs commit atomically with place updates and never evict (32 KiB cap;
new admissions fail closed). Use globally stable host session/sequence IDs, not text.
Current claim/haul capability checks run before every physical delivery including
reopened outboxes. Revocation throws and retains the outbox/hand unchanged; the
host must cancel already-in-flight remote work and explicitly authorize any resume.
A generic runtime denies physical haul delivery by default, including reopened
outboxes; supply an explicit current-authority callback or use StorageSession.
Receipt projection retains the wire resource-ID grammar, never item metadata.
Before model dispatch, phrase/ray/claim/capability gates run; prompts contain only
the exact authorized haul alias (none for remembering), not substring matches.
Haul escalation uses a fixed coordinate-free empty-plan request, including when
replaying an older checkpoint containing a verbose escalation prompt.
Serialize this session's accept/context updates/drain and retain single-writer
ownership across processes. Storage checkpoints bind to a digest of the helper ID
and authenticated host-supplied owner identity, never the raw owner identifier.
Reopening with another owner fails before alias projection or outbox delivery;
changing the session owner permanently revokes that session, even if the original
owner returns before an await completes. Pending interpretations and every next
delivery stay fenced; an authorized host must establish a new session to resume.
An existing nonempty unbound checkpoint requires explicit host ownership migration;
it is never silently adopted. Copying hosts preserves the binding and requires the
same stable authenticated owner identity. Ownership transfer is not an automatic
API: the host must fence the old writer, cancel/reconcile in-flight work and
explicitly authorize migration/reset before serving a new owner. The generic
HelperRuntime is a trusted host API, not an owner-facing authorization boundary.
This does not add a production host or server restart reconciliation policy.

`accept` commits the reducer output/outbox before any action is sent. `drain`
sends one pending action, validates its correlated receipt, and commits that
receipt's reducer transition and new outbox together. On restart call `drain`
before accepting new events. A failure/invalid receipt leaves the pending action
intact. The caller must durably enqueue inputs until `accept` succeeds.

The delivery adapter MUST durably deduplicate the unchanged `correlation_id`
(including replies/model requests) and replay the same final receipt on retry.
A crash after an external effect but before checkpointing its receipt necessarily
resends that ID. Memory cannot make an arbitrary external side effect exactly
once. Keep the same body/adapter receipt history when moving hosts; this library
does not claim the current reference adapter preserves receipts across a server
restart. Disconnection/body reappearance/world reconciliation remains #56/#41.
Model delivery goes through the existing recorded-reply port (#48), outside the
pure reducer. Missing recordings must stay fatal; do not substitute a live model.

To migrate, stop/fence the old writer and copy the entire helper directory
(including `CURRENT` and generations) to the new data root. Use the same helper ID
and remote adapter/world; never run both copies concurrently. No absolute paths,
provider state or process handles are in the memory files.

## Verification

`node --test minds/test/memory.test.js` runs 12 tests, including SIGKILL after all
six commits of a four-action move-block job and after all five external deliveries
before receipt commit. It compares the whole durable deterministic adapter fixture
world, mutation count and receipts with an uninterrupted run. A separate test
kills after each of 13 filesystem mutation/fsync boundaries within a checkpoint;
each restart selects either the old or complete new snapshot. Further cases cover
new-process named-place lookup, copying a helper mid-job, isolation, corruption,
capacity/headroom, oldest-first eviction, malformed evidence and concurrent writes.
These are offline synthetic worlds, not live Minecraft/container-transfer proof.
The suite is included in `npm --prefix minds test` and can also be run through
`node evals/jobs/run.mjs --only memory` (26 tests including fourteen storage regressions).
With Paper running, `eval "$(demo/server.sh env)"; CRAFTMAX_STORAGE_PAPER=1 node --test evals/jobs/storage-paper.test.mjs`
proves the literal two-session transfer (1 pass, 3/3 stone, no question) against
wire, owner container packets and RCON. It runs in the full advanced CI shard,
never added to the PR smoke budget.

## Opt-in idle consolidation

`consolidation.js` and `HelperRuntime.consolidate` maintain hints only, through
the existing atomic checkpoint and single-writer guard. Legacy reflections are
private and unreadable without an author; explicit author/visibility/scope tags
survive save/load and never merge across authors or scopes. Old `scope` labels
alone grant no sharing authority. No controller bans or consumed IDs are evicted.
Only explicitly expiring low-value notes are pruned. See
[`programs/LEARNING.md`](../programs/LEARNING.md) for the shared owner budget,
idle/away gates, bounds and host-owned authentication/scheduling contract.