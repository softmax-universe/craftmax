---
proposal_id: mcp-readonly-resources
status: shipped
priority: medium
origin: "critic:craftmax-saturation"
source: docs/ideas/mcp-fencing-and-resources.md
issue: 135
created: 2026-12-10
critic_verdict: auto_approved
requires_human_choice: false
patch_kind: capability
subsystems: [driver, ideas_and_specs]
touched_paths: [driver/src/mcp.mjs, driver/test/mcp-resources.test.mjs, docs/ideas/mcp-fencing-and-resources.md, docs/specs/implemented/2026-12-10-mcp-readonly-resources.md]
estimate:
  slices: 1
  cost_usd_p50: 3.5
  cost_usd_p90: 9.0
  wall_minutes_p50: 76.8
  wall_minutes_p90: 391.5
  runs_p50: 5
  runs_p90: 26
  judge_revisions_p50: 0.0
  judge_revisions_p90: 0.0
  basis: "repopt base-rates driver, 1 slice: 87 repo samples, zero matched driver samples. Duration/run quantiles retained; recorded dollar zeros are unmeasured, not free work. Dollar estimates are explicit cold-start forecast priors, not measured spend."
approved_by: "critic:selective"
approved_at: "2026-12-10T05:21:32+00:00"
---

# MCP read-only resources over the existing stdio session (Part of #135)

## 1. Problem & Measurable Target

At promotion (before PR #223), the MCP server derived tools from the wire schemas, but advertised only
`tools` and has no resources (`driver/src/mcp.mjs:63-71`). Agents must poll tool
calls to find the same local helper snapshot. Expose two discoverable, read-only
resources without adding a transport, credential store, writer or world query.

This is only the resource portion of the parent idea. HTTP, generation takeover
and idempotency remain unapproved design work. Do not close issue135 or mark its
whole idea shipped when this subset lands.

## 2. Black-Box Behavioral Contract & Edge Cases

Required Invariant:

- `resources/list` advertises exactly `craftmax://manual` and `craftmax://state`
  with explicit MIME types and descriptions through the existing stdio server.
  Unknown URIs fail without an action or fallback world query.
- The manual is generated from exactly the same current model-facing tool
  projection used by `tools/list`: names, descriptions and strict input schemas,
  including helpers/events. It must not expose trusted-only preview operations
  or approval/lease fields suppressed by `actionTools`. Manual content is data,
  not newly authored model steering. No static parallel operation registry.
- State is a JSON object with the same `helpers` array as a successful current
  `helpers {}` tool call, including only already projected capabilities and last
  observed state. Before state reads use the existing `session.check()` guard.
  A helper with no state stays unknown/absent by the existing projection rules;
  `body.gone` removes it, reappearance cannot retain its previous state, and a
  closed/disconnected session must not return a success-shaped stale snapshot.
- Both reads are strictly local: zero `session.act`, `connector.act`, reconnect,
  `pull`, query, helper mutation, filesystem writes or network requests. They do
  not add any information beyond current tool discovery/helper projection.
  No raw event ring, owner chat, environment, endpoint URL, token, private
  authority/custody object, or credential file content may be added by this feature.
- Existing tool schemas/behavior, private owner text gate, random action IDs,
  no uncertain resend, single adapter connection and all admission/stop fences
  remain unchanged. Existing permitted helper fields are not silently expanded.
- No new wire schema, adapter operation, partner contract/launch threshold,
  model/provider selection, auto-upload, live service or public listener.

Suggested Mechanism:

Reuse `createMcpServer`, its `tools` array and session projection. Register MCP SDK
resource handlers beside existing tool handlers. A small pure serializer may be
shared by the helpers tool/state resource to avoid drift. Prefer one focused
`driver/test/mcp-resources.test.mjs` using the existing SDK InMemoryTransport and
fake-session conventions; any simpler mechanism meeting the invariants is valid.
Do not invent a process-exclusion prerequisite: the reads add no writer.

## 3. Executable Acceptance / Blind-Check Command

    npm --prefix driver ci --ignore-scripts --no-audit --no-fund
    node --test driver/test/mcp.test.mjs driver/test/mcp-resources.test.mjs
    npm --prefix driver test
    repopt doctor . --run-probes --quiz

The test file was delivered by PR #223. The frozen acceptance cases below
are retained; the reconciliation evidence at the end records current results.
Focused in-memory tests demonstrate:

1. SDK client discovery/read round-trip for both URIs; unknown URI error.
2. Parsed manual parity with `tools/list`, including strict preview projection
   and schema constraints. No trusted-only custody fields leak through docs.
3. State/helper-tool equality for empty, appeared/no-state, fresh mc.state,
   multiple helpers, gone, reappeared and closed/disconnected sessions. Reads
   must observe updates rather than capturing a snapshot at server creation.
4. Spy session/connector action counters stay zero for every resource operation,
   including error cases; no resource read calls reconnect/query/pull.
5. Secret sentinels placed only in fake connector configuration/private fields,
   raw events and environment do not occur in resource results. Preserve the
   existing explicitly projected helper data, not an indiscriminate object dump.
6. Existing MCP tests stay green, including random `session-act-UUID` IDs and
   direct denial of trusted preview custody calls.

No physical/Paper or model-quality claim follows from in-memory tests. Land under
normal independent exact-head cold review and all repository-required checks;
no red-main or optional-workflow waiver is granted by this promotion.

## 4. Subsystem Touch-Set

`driver/src/mcp.mjs`, a small driver-local serializer only if useful, focused new
`driver/test/mcp-resources.test.mjs`; minimal parent-idea outcome note and this
routed spec for provenance. Keep AGENTS.md, OPTIMIZE.md, manifest, partner docs,
wire schemas, adapter, credential handling and action ID machinery untouched.

## 5. Decomposition Slices

1. MR-1 — delivered by PR #223 (historical frozen scope): implement both read-only stdio resources and all
   focused parity/lifecycle/privacy/zero-effect tests; run driver acceptance,
   independent cold review, exact-head CI and merge to main. Commit this frozen
   routed spec with implementation. In the parent idea, record only this subset
   as delivered, leaving HTTP/fencing/idempotency unchecked. Close the builder
   card only after verified MERGED state and exact-head required green checks.

## Critic Decision & Evidence

Four axes:

- Boundary: passes for this narrow local projection; full HTTP/fencing bundle is
  not authorized. Product-neutral runtime changes are not needed.
- Leverage/dedup: modest immediate developer leverage, independent of physical
  job/custody hosts. All569 current nonterminal cards were paginated to
  `has_more=false`; no read-only-resource builder found. Existing MCP slice7 is
  already merged tool support, not resources. Existing AS-1 and blueprint
  builders are retained rather than duplicated.
- Reuse: `driver/src/mcp.mjs:31-60` already creates the authoritative tool list,
  `:69-90` guards and projects helper state; tests use SDK in-memory transport at
  `driver/test/mcp.test.mjs:22-28`. No upstream body skills need porting.
- ROI: one PR, two subsystems including administrative spec provenance; zero
  protected paths. Fresh base rates retained above. Effective manifest/CP policy
  currently permits480min p90 and $30 p90, two slices/two subsystems. Earlier
  issue135 disposition was an unposted offer under90min policy, not a rejection
  or human denial. The critic prompt's90min summary is stale relative to the
  effective approval policy; no policy was edited for this candidate.

Fresh pre-implementation evidence at main
`4e96cd3c076b8b3cf2329dff978f2bb54bb4b99a`: existing MCP tests7/7 pass,
`repopt doctor . --quiz`144 checks pass. These verify reuse/baseline, not the new
resource implementation. Effective main protection requires regression-gate,
regression-gate-physical, demo, repopt-hygiene, villager-pack and
require-job-timeouts; admin enforcement is on. Inherited rulesets and effective
branch rules returned empty arrays; repository acceptance still applies.

## Delivery reconciliation (2026-12-14)

Audited on main `f7175f96` (not a new implementation request). Delivery cost,
worker runs and active minutes were not recovered; estimates above remain
forecasts, not actuals. No physical/Paper, live-model or production metric claim.

MR-1 is complete: [PR #223](https://github.com/softmax-universe/craftmax/pull/223)
merged 2026-12-10T10:24:58Z as
`bbfb26362fa5c84cfdce622d62fbea4ae41c1386`, verified ancestor of audited main.
[Independent exact-head approval](https://github.com/softmax-universe/craftmax/pull/223#issuecomment-7577909282)
references final head `0baeaddc75d64d3dc6ec88a363e11cb92e5ee0b8`.
`gh pr checks 223 --required` reports all six required checks pass
(regression-gate, regression-gate-physical, demo, repopt-hygiene, villager-pack,
require-job-timeouts). These are original delivery checks, not this docs PR's CI.

| Contract / acceptance | Source and exercised proof | Outcome |
| --- | --- | --- |
| Discovery, exact two URIs, MIME/description, unknown URI denial (case 1) | `driver/src/mcp.mjs:74-95`; `driver/test/mcp-resources.test.mjs:74-111` | Pass |
| Same tools/manual projection, strict schema and trusted-field exclusion (case 2) | `mcp.mjs:32-69,81-86`; resource test `:83-106` | Pass |
| Live guarded helpers equality, empty/no-state/fresh/multiple/gone/reappearance, closed/disconnected and private-fault refusal (case 3) | `mcp.mjs:71-73,87-94,108-110`; resource test `:113-164,186-206` | Pass |
| Local-only zero-effect reads including failure; no extra config/env/event/chat/authority disclosure (cases 4-5) | Handler has only tool/helper serialization and `session.check()`; resource test `:17-45,108-110,137-206` spies and projection immutability assertions | Pass |
| Existing tool, random IDs, preview/Stop custody, text/admission behavior; no new transport/schema (case 6 / boundary) | `driver/test/mcp.test.mjs`; full driver suite; delivery diff restricted to MCP resources, tests, census and subset docs | Pass |

Executed exact section 3 dependency install and focused command: 14/14 pass
(six resource tests plus eight existing MCP tests). `npm --prefix driver test`:
2,063 pass, zero failures, one existing environment-gated skip (not a pass).
The skip is unrelated to these resource acceptance cases. Repository-wide
fast/doctor results are recorded below; no MR-1 clause remains unknown or failed.
Only MR-1 is shipped. Parent #135 stays open/unshipped: HTTP, generation takeover
and idempotency are still outside this delivered subset.
