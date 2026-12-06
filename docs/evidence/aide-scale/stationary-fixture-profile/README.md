# Stationary fixture scalability — Part of #43

Fixture-only proof, NOT AIDE acceptance or a capacity verdict. No AIDE backend,
provider or model was run. The proposed 300 helpers / 16 physical cores /
p99 <250ms remains an UNAPPROVED STAND-IN, not a gate. The real AIDE/reference
100/300 audit, design.md verdict and launch.md row remain open.

## Invariant and mechanism

Required invariant: actual Mineflayer owners, owner/body bijection, real local
chunk/entity/chat/block observations, helper action receipts, and unchanged
1,200,000ms setup / 30,000ms per-preparation / 30,000ms teardown safety budgets.

Suggested mechanism implemented: stationary owner physics off, two-chunk client
view containing the +/-7-block plot, and cleanup over at most eight independent
owner sockets. The Mineflayer physics plugin remains loaded for teleport ACKs and
position updates. Ordinary owner defaults stay physics-enabled/far-view, walking
explicitly refuses disabled physics, and helper/server physics remain unchanged.
Every owner is checked connected when setup completes. No server source or new
dependency is involved. These settings are not a general moving-owner shortcut.

## Measured before/after on one shared slot

Original failed baseline is imported byte-for-byte from
5be6f6e2fff61500ad11ceae7dcbca50cd9c1cc4 (rm/aide-scale-profile-300).
Original and fresh runs both have cpu.max=400000 100000 and
memory.max=15032385536 (four CPU-time quota /14GiB, NOT four physical cores).
The fresh run was additionally launched with taskset -c 0-3; host.json includes
its live process affinity. These are different shared-host runs, not an isolated
hardware-normalized speedup experiment.

| Run | Status | Setup ms | Successful logons | Unique mappings | Instructions | Logoffs | Teardown ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Before, requested300 | FAILED setup deadline | 1200168.618 | 204 | 203 | 0 | see frozen failure | see frozen failure |
| After100 | complete | 39367.254295 | 100 | 100 | 100 | 100 | 1790.429338 |
| After300 | complete | 316649.936077 | 300 | 300 | 300 | 300 | 12396.368104 |

Paper logs independently show100/300 actual logins. Every setup mapping is unique
in logical/body/player/uuid/username. Each instruction includes a successful real
mc.goto reset receipt and matching owner mc.heard; these are preparatory actions,
not the full five-action policy jobs. The legacy frozen profiler's scope string
says 'no jobs/actions'; that raw string is preserved, not silently repaired.
The separate real two-owner five-action/three-view regression passes with the
same stationary settings (two-owner-three-view-smoke.log.gz).

Whole-profile CPU shares below are recomputed consistently using V8 timeDeltas
(not just sample counts); this is why the rounded historic sample percentages
49.204/19.177 differ slightly from the weighted baseline49.209/19.202.

| Run | Samples | Inclusive Mineflayer doPhysics % | Self minecraft-data Version % |
| --- | ---: | ---: | ---: |
| Before300 (failed) | 117824 | 49.208949 | 19.201697 |
| After100 | 7168 | 3.665258 | 0.125403 |
| After300 | 53477 | 11.459513 | 0.066648 |

Physics is not claimed absent: the plugin still handles synchronization. Version
work is avoided on the stationary simulation path, not globally monkey-patched
or replaced with shared mutable bot state. Maximum per-preparation time was
1000.432229ms (100) and11560.446626ms (300), under unchanged30000ms bounds.
Whole fixture wall times were71507.102416ms and542493.241797ms respectively.
Peak sampled Node RSS was984965120 and2777034752 bytes. Maximum sampled Node
loop delay was112.852991 and3510.632447ms; the latter is explicitly not a
p99<250ms pass. No AIDE throughput, model latency, or launch clearance follows.

## Preserved failures

checkpoint/ archives remain unchanged, including all failed attempts:
- physics-only:100 complete;300 operator-stopped at145 mappings during claim.
- physics-off/view2 with serial cleanup:100 complete;300 completed setup and
  instructions but FAILED unchanged30s teardown after99 logoffs.
- first bounded-cleanup attempt:100 complete;300 reached300 mappings then was
  operator-stopped at89 instructions for a worker checkpoint, with its returned
  RCON-closed failure retained. It is not counted as a success.

Fresh success files live alongside checkpoint/, never overwrite those failures.
summary.json contains source SHA256s, raw uncompressed artifact SHA256s, stages,
counts and measured profile shares. Result/operations/samples/Paper logs/CPU
profiles are gzip archives; collector scans them against fixture secret values
before archiving. Credentials/worlds must never be staged.

## Reproduce and verify

On an owned disposable Linux slot, from repository root:

    taskset -c 0-3 bash docs/evidence/aide-scale/stationary-fixture-profile/reproduce.sh /absolute/unused/work
    python3 docs/evidence/aide-scale/stationary-fixture-profile/collect.py /absolute/unused/work
    node --test ops/aide-scale/*.test.mjs

Reproducer installs driver before evals (evals copies the driver), resolves JDK
home before the max-players wrapper, builds/tests the adapter, and owns fresh
2/100/300 worlds on isolated ports29665/29675/29680. Paper Xmx5G, Node old-space
7168MiB, V8 sample interval10000us, max-players400; Paper view8/simulation6 stay
unchanged. Shared slot quotas are recorded, not a physical-core assertion.

Local checks on the integrated implementation: driver691/691; evals68 pass/1
explicit live-owner skip; ops31 pass/4 gated real-backend skips; repopt doctor
--run-probes --quiz95 checks; Gradle test jar BUILD SUCCESSFUL; villager35/35 and
166/166 recorded cases. The fresh2-owner smoke actually exercises its gated real
Paper test separately. Hosted exact-head CI and independent review are required
on the PR before landing; this file does not stand in for them.
