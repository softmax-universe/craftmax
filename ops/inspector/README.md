# Private offline helper inspector (#76)

From the repository root (Node 22+, driver dependencies installed):

```
node ops/inspector.mjs PRIVATE_WIRE --body HELPER_ID --plans PRIVATE_PLANS --out inspector.html
```

Open the resulting private HTML locally. It contains selected-helper coordinates,
planned block IDs and receipt outcomes, so treat it as world data, not anonymous
telemetry. Files are exclusive, mode0600. No HTTP service, external assets, game
execution or model access is added. A hash-pinned inline script implements a
record-order time slider, top-down/layer map and adjacent sanitized timeline.
Grey cells are actual recorded near/scan observations; unknown/hashed block names
are not reconstructed. Blue trail segments use only the helper's observed position
and split by session/generation; never owner/entity positions. Chat, player names,
prompts and replies remain withheld by #44/#75. This is not lossless world replay.

Without `--plans`, old version-1 logs display their trail and `no plan recorded`.
`--job SHA256` selects a particular job fingerprint (absent jobs fail closed).
Multiple accepted plans switch at their decision boundary; no earlier job is
silently reused after replacement. Closed regular NDJSON snapshots only, bounded
by the timeline reader (32MiB,100k rows,1MiB/row). Live-follow is not implemented;
regenerate from a closed recording. No output overwrite or symlink-following.

## Additive shared spatial-plan sibling journal

Keep #75's transition journal unchanged. Each line of this separate journal is:

```
{version:1, kind:"spatial-plan", session, body, cause_seq,
 job_id, cells:[{x,y,z,block}], plan_sha256}
```

`recordPlan(log, trigger, {job_id,cells})` from `plan.mjs` is a trusted mind/driver
seam called only after a typed plan has actually been accepted, before dispatch.
It hashes the job ID and projects only bounded unique integral cells (1..4096,
Minecraft block IDs), creates the WireLog decision, and returns `{trace,record}`.
Persist the record in a private sibling journal; propagate `trace` to the plan's
wire actions. No raw model output or arbitrary metadata is accepted. Version1
hashing is SHA256 of UTF-8 `JSON.stringify({job_id:hash(originalJobId),cells})`,
with keys in that order and cells projected in x,y,z,block order; cells retain
accepted plan order. `hash(originalJobId)` itself hashes JSON.stringify of the ID.
The record's `cause_seq` names the decision row (not the inbound trigger).
The decision's existing `payload.data.sha256` MUST equal `plan_sha256` and the
recomputed spatial projection digest. Credentials redacted in the decision cause
a mismatch, not a fallback. Existing decision/model privacy is not weakened.
A digest join detects mismatch, not malicious journal forgery or producer identity;
only consume journals from your trusted host. It grants no execution authority.

Done/pending/failed is derived from actual correlated wire acts/acks, not from
job prose or an emitted completion reply. Only matching cell/material placement
(or dig-to-air) with exact done/placed (done/broken) counts. Joins bind helper,
session, endpoint, generation, action ID, causal plan ancestry, decision boundary,
dispatch-before-receipt and exact receipt cause. Duplicate, foreign, missing,
uncertain or credential-redacted outcomes never prove done. Pending includes
unknown, in-flight or unproven cells. Failed cells can recover after a new valid
successful action. Counts mean recorded job effects, not enduring current world
truth: unrelated later world edits are not replayed. Correct-cell skips without
a matching mutation receipt remain pending in this first version.

## Qualification

```
node --test ops/inspector/*.test.mjs
CRAFTMAX_PLAYWRIGHT=/external/playwright/index.mjs node ops/inspector/browser-check.mjs
```

The default browser probe is an explicitly authored wire regression fixture, not
a physical roof claim. To qualify the actual reference roof producer, use a fresh
absolute private capture directory outside the checkout:

```
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_INSPECTOR_DIR=/private/fresh-capture CRAFTMAX_BUILD_ONLY=build-roof npm --prefix driver run conformance -- --suite build
CRAFTMAX_PLAYWRIGHT=/external/playwright/index.mjs node ops/inspector/browser-check.mjs /private/fresh-capture/inspector.html
demo/server.sh down
```

`inspector-capture.mjs` observes actual serialized WebSocket sends and inbound
frames; no receipts are synthesized from audit/world assertions. The existing
roof story still drives the public reducer and independently checks all200 blocks
and material conservation through owner and RCON views. The accepted plan is
recorded after reducer admission. This is a disposable reference-side producer,
not an operator-produced artifact, production runtime or adapter deliverable.
The Repo Manager explicitly authorized this provenance qualification for box3.
No provider or model is selected; the roof reducer needs no inference call.
Keep raw captures private; never commit bearer files or raw player-bearing logs.
