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

Target: zero repository contract text that names a specific Mac as the required
target; native cards claim only a Mac that passed fresh discovery in the current run.

## 2. Black-Box Behavioral Contract & Edge Cases

Required Invariant:

- Eligible Mac capacity is discovered fresh at claim time: Aurora CP `/v1/workers`
  entry with capabilities `macos` and (for Swift work) `swift`, `status=online`,
  not retired/draining/`manual_hold`, free slots, plus a live read-only probe
  (`hostname`, `swiftc --version`) in the current run. Stale observations,
  earlier-run results and candidate lists are not eligibility.
- `daveey-mini-0` and `daveey-mini-1` are discoverable candidates only, never
  hardcoded targets.
- Heavy builds and native acceptance never fall back to David's MacBook Pro
  (`mbp` / `macbook`). With no eligible Mac, park on a typed capability wait.
- Obsolete waits that name only a retired or offline host are replaced by capability-based
  work or waits. Unrelated holds, real native acceptance, world-identity and
  Minecraft-authentication gates are preserved; Node/mock/replay evidence never
  substitutes for native acceptance.
- `CraftMax.app` (`t_651a0891f3504052`, PR #509) continues portable implementation
  independently and runs native acceptance on whichever Mac passes discovery.
- Registry readback (2026-12-16, Aurora CP `GET /v1/workers`): owner restored
  `daveey-mini-0` (`status=online`, `host_type=mac-mini`, `max_slots=1`,
  `active_slots=0`, `draining=false`, `manual_hold=false`, `claim_epoch>=1`,
  capabilities include `macos`, `swift`, `machine:daveey-mini-0`, verified via
  unattended `tailnet.tool_exec` from `hermes-hub` and `worker-a1`). Registry
  mutations (retire or restore) belong to the fleet owner in hermes-hub, not this repository.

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
