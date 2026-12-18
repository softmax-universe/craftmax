---
proposal_id: mac-capacity-discovery
status: active
priority: high
origin: "lane-chat:craftmax-mini0-unavailable-fleet-20261214"
created: 2026-12-14
critic_verdict: auto_approved
requires_human_choice: false
patch_kind: contract
subsystems: [ops, ideas_and_specs]
touched_paths: [OPTIMIZE.md, docs/specs/active/2026-12-14-mac-capacity-discovery.md, scripts/check_mac_capacity_contract.py, scripts/test_check_mac_capacity_contract.py, .github/workflows/repopt.yml]
approved_by: "owner:david"
approved_at: "2026-12-14T13:12:28+00:00"
---

# Fresh Mac capability discovery (`daveey-mini-0` restored 2026-12-16)

## 1. Problem & Measurable Target

Native work (`examples/macos-ptt`, the `CraftMax.app` card `t_651a0891f3504052` / PR #509,
real Minecraft/Fabric acceptance) needs a Mac. Workers previously hardcoded `daveey-mini-0` while it was retired and
burned runs retrying a dead host. On 2026-12-16 the owner restored Mac Mini Zero to the fleet.

Updated owner directive (2026-12-15): "why do you need me to confirm when I specifically asked you to use Mini One? Get all this work scheduled and running".

Target: CraftMax.app native build/GUI acceptance uses authorized `daveey-mini-1`
(Mini One), with current identity/health verification, not another host-choice ask;
zero retry loops against excluded `daveey-mini-0`. Other native work still discovers
eligible Mac capacity fresh. This supersedes the earlier blanket no-named-host rule.

## 2. Black-Box Behavioral Contract & Edge Cases

Required Invariant:

- Eligible Mac capacity is discovered fresh at claim time: Aurora CP `/v1/workers`
  entry with capabilities `macos` and (for Swift work) `swift`, `status=online`,
  not retired/draining/`manual_hold`, free slots for new claims (not a prerequisite
  to continue an existing run), plus a live read-only probe
  (`hostname`, `swiftc --version`) in the current run. Stale observations,
  earlier-run results and candidate lists are not eligibility.
- CraftMax.app native build and GUI acceptance MUST use authorized `daveey-mini-1`
  (Mini One). Verify scheduler worker `mini` maps to that physical host using live
  registry and host/toolchain readbacks; repair mismatches through supported fleet
  controls. Fresh discovery checks identity and health, not host-choice authorization.
  Do not ask for host-choice reconfirmation or redispatch native acceptance onto Linux.
- Heavy builds and native acceptance never fall back to David's MacBook Pro
  (`mbp` / `macbook`). With no eligible Mac, park on a typed capability wait.
- Obsolete waits that name only a retired or offline host are replaced by capability-based
  work or waits. Unrelated holds, real native acceptance, world-identity and
  Minecraft-authentication gates are preserved; Node/mock/replay evidence never
  substitutes for native acceptance.
- Preserve existing CraftMax.app implementation owner `t_651a0891f3504052` / PR #509
  and its Mac build/test progress. No duplicate app writer or synthetic work from
  superseded specs. Remaining lifecycle/Fabric implementation, actual native command
  delivery and window-switch acceptance, independent review, required CI, merge and
  safe deployment stay in scope; build/unit tests alone do not close acceptance.
- Clear obsolete unknown-Mac-selection waits, preserving unrelated holds and real
  TCC/login consent, authentication and world-safety gates. Host authorization does
  not permit security bypass, destructive world changes or killing unknown processes.
  Follow [the app acceptance runbook](../../runbooks/craftmax-app-mini-one.md).
- Registry readback (2026-12-14, Aurora CP `GET /v1/workers`): worker
  `daveey-mini-0` is `status=retired`, `max_slots=1`, `active_slots=0`,
  `readiness.admission_hold=true`, `last_seen_at=2026-12-14T00:18:08Z`, so it
  receives no claims; credentials and data are untouched. Registry mutations
  (restore or removal) belong to the fleet owner in hermes-hub, not this repository.

Non-Goals: changing fleet registry state from this repo; a discovery daemon; new
cryptographic or custody layers; generating implementation work from
superseded mini-0-specific specs.

## 3. Executable Acceptance / Blind-Check Command

```sh
python3 -m unittest discover -s scripts -p test_check_mac_capacity_contract.py && python3 scripts/check_mac_capacity_contract.py
```

The guard fails if OPTIMIZE.md lacks the invariant, or if any active spec, runbook,
note, workflow or script names `daveey-mini-0`/`mini-0` as a hardcoded target
without a discovery/candidate/restore/retired/obsolete qualification on the same line.

## 4. Subsystem Touch-Set

`ops` (`scripts/`, CI guard), `ideas_and_specs` (`OPTIMIZE.md`, this spec).

## 5. Decomposition Slices

1. **MC-1 (this PR, one slice):** invariant in OPTIMIZE.md, this spec, static guard
   with positive and negative controls, CI wiring. No dependencies.