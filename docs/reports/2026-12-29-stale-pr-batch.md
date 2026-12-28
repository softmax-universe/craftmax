# Oldest inactive pull-request batch — 2026-12-29

## Scope and method

Compared against main `b0188687dc2dd7d1bdd94112bea272f34b3ca8fc`.
Selected in ascending creation order from open pull requests, using the existing
`orphan-pr-sweep` comments (no active owning card), last commit dates and current
PR activity as inactivity evidence. Draft status alone was not an inactivity test.
Excluded [craftmax 335](https://github.com/softmax-universe/craftmax/pull/335)
because its evidence/continuity work and unfinished live acceptance are explicit,
and [craftmax 409](https://github.com/softmax-universe/craftmax/pull/409) because it
is explicitly WIP with outstanding custody findings. Replaced them with the next
inactive candidates, through 417. Did not touch
[craftmax 695](https://github.com/softmax-universe/craftmax/pull/695).

Read original merge-base-to-head implementation/test patches, not just filenames.
Compared changed behavior with current implementations, witnesses and main history.
Re-read PR heads/activity immediately before recording outcomes; none of these
15 heads had changed. This is a triage decision, not merge approval or proof of
live behavior. No branch is deleted, rebased or force-pushed. Retained changes
need focused current-main ports, not resurrection of historical branch contents.

## Outcomes (15)

| Pull request / inspected head | Outcome | Diff-to-main evidence and reason |
| --- | --- | --- |
| [171](https://github.com/softmax-universe/craftmax/pull/171) `e54a2970` | Close: obsolete integration | Adds `Aide2Bridge.sendChat/cancelChat`, pinned live-thread notifications and Deck relay routing. Main retired that bridge and Command Deck; `examples/flightdeck/run.mjs` now forwards to a separately managed daemon, without relay injection or JS runtime lifecycle. Applying this patch would restore a retired control path. |
| [213](https://github.com/softmax-universe/craftmax/pull/213) `1180da4e` | Close: obsolete integration | Actual fix is `#prune(changed = false)` plus propagating `states.delete(body)` to notify subscriptions on re-announcement in `connector/aide2.mjs`. That state/subscription owner is deleted on main; this is not a missing change to current `connector/index.mjs`. The branch also carries unrelated historical evidence; do not port it wholesale. |
| [221](https://github.com/softmax-universe/craftmax/pull/221) `92839ce0` | Close: obsolete integration | Voice-only reply guidance, `/api/voice/prewarm`, coalesced owner queries and PTT key-down prewarm are wired to removed `Aide2Bridge`/Command Deck voice controls. Main's daemon-only target must not acquire this old JS cognition path. This does not assert equivalent acoustic behavior. |
| [233](https://github.com/softmax-universe/craftmax/pull/233) `a054414b` | Close: retired test target | Patch tests HTTP SSE burst behavior, real focus/blur/PTT cancellation and sanitizer allocation in the old Command Deck sidecar/UI. Those implementation and test owners are gone; importing the tests would recreate a retired stack, not cover the active daemon client. |
| [251](https://github.com/softmax-universe/craftmax/pull/251) `8434f22e` | Close: covered by main | Main commit `e289c710` ([260](https://github.com/softmax-universe/craftmax/pull/260)) implements Bukkit state parsing, duplicate/material validation, explicit-property merge over legacy orientation, placement and canonical query state. Current `BlockStatesTest`, Paper smoke and `interface-shapes.test.mjs` retain witnesses. Focused wire tests pass. |
| [252](https://github.com/softmax-universe/craftmax/pull/252) `b5a66663` | Close: obsolete host integration | Adds bounded advisory world memory, receipt-backed landmarks/clear pruning, taught facts and gaze ranking. Main retains `connector/world-memory.mjs` and bridge helpers, but this diff's `Aide2Bridge` registration and Command Deck configuration owners are deleted. Not a claim that current daemon has every proposed memory behavior. A future target need must port only the Minecraft projection to the current owner. |
| [253](https://github.com/softmax-universe/craftmax/pull/253) `b61b4229` | Close: covered by main | Chest category sorting landed in `62700dd3` ([270](https://github.com/softmax-universe/craftmax/pull/270)); farm/tree upkeep landed in `93669bc7` ([331](https://github.com/softmax-universe/craftmax/pull/331)). Current policies retain explicit receipt/budget/protection semantics and add truncated-terminal receipt reconciliation. Registry/farm/tree tests pass; this old combined patch must not undo later fixes. |
| [256](https://github.com/softmax-universe/craftmax/pull/256) `76f5c450` | Close: obsolete duplicate integration | Same bridge/Deck landmark hooks as 252 with additional memory edge-case tests. Current memory helpers survive but the old registration/launcher integration does not. Neither stale branch should restore the removed runtime or be treated as proof of active-daemon feature parity. |
| [317](https://github.com/softmax-universe/craftmax/pull/317) `936b10af` | Close: covered and superseded | Main `ebae85d0` ([319](https://github.com/softmax-universe/craftmax/pull/319)) landed bounded Fabric/Paper six-face structure observation, shared 8192-cell budget, 64-offset bound, floor/seed schemas and dispatch tests. Later `8da66acc` ([953](https://github.com/softmax-universe/craftmax/pull/953)) and `76cee5a0` ([1016](https://github.com/softmax-universe/craftmax/pull/1016)) improve terrain/sloped boundaries. Focused public-wire tests pass. |
| [338](https://github.com/softmax-universe/craftmax/pull/338) `98a862ea` | Close: superseded | Extracts shared ceil(chars/4) note cap/duplicate-subject checker and deduplicates historical notes. Main `b843243a` ([759](https://github.com/softmax-universe/craftmax/pull/759)) has the shared dependency-free checker imported by strict PR CI, covers session-gotchas too, and tests actual 3000-token headroom. Four checker tests pass. Old note deletions are context-dependent, not a reason to replay stale prose. |
| [355](https://github.com/softmax-universe/craftmax/pull/355) `8d26dc4d` | Keep open: real unported fix | Main `driver/src/rcon.mjs` still installs raw `reject` on command and marker waiters; only success clears the command timer. Patch routes both rejects through shared cleanup and adds real TCP child-process exit regressions for disconnect during command/marker. Needs a focused current-main replacement with those regressions and exact census update; do not close as covered. No push to its branch. |
| [368](https://github.com/softmax-universe/craftmax/pull/368) `155ff40c` | Keep open: residual guard not on main | Old specific note-line removals are already absent, but proposed `scripts/check_notes_refs.py`, CI invocation and quiz guard are not present. Its regex only recognizes certain backtick paths, not all markdown references. Needs a current-main port with fixtures for relative/scoped/historical references, not blind rebasing old notes or claiming the guard shipped. No push to its branch. |
| [374](https://github.com/softmax-universe/craftmax/pull/374) `5279642b` | Close: retired dispatch owner | Adds command-time `owner_snapshot_json` forwarding/freshness fences to removed `native-deck.mjs` voice/web paths. Current companion `src/daemon.rs` constructs command snapshot payloads; resurrecting old native Deck dispatch would create competing ownership. No claim of live pointing acceptance. |
| [383](https://github.com/softmax-universe/craftmax/pull/383) `1d73c4de` | Keep open: residual docs fix | Main still contains several exact removed-link lines, including `connector/README.md`'s owner-preemption link, AIDE shim/product links and creative-build registration link. Proposed `driver/test/doc-links.test.mjs` is absent. Not already covered. Needs scoped current-main link repairs plus a tested checker; old suggested `capability-catalog.mjs` destinations must be revalidated against current architecture. No push to its branch. |
| [417](https://github.com/softmax-universe/craftmax/pull/417) `2df240a9` | Close: superseded UI | Adds toggleable Memory search, shared SVG copy controls and Bus envelope inspector to retired JS UI modules. Main `b5684122` ([482](https://github.com/softmax-universe/craftmax/pull/482)) deliberately moved to a narrative Memory feed without JSON-copy controls; `f599028b` ([723](https://github.com/softmax-universe/craftmax/pull/723)) then removed the parallel JS engine/UI. Restoring old module set contradicts both changes and the module-count ratchet. |

## Recorded GitHub state

Verified after the batch: 12 closed (171, 213, 221, 233, 251, 252, 253, 256,
317, 338, 374, 417); three remain open with concrete retention comments:
[355](https://github.com/softmax-universe/craftmax/pull/355#issuecomment-8169320507),
[368](https://github.com/softmax-universe/craftmax/pull/368#issuecomment-8169320750),
[383](https://github.com/softmax-universe/craftmax/pull/383#issuecomment-8169321532).
Each closure also has its reason recorded on its own PR. All branches retained.

## Verification and limits

- `python3 scripts/flightdeck_growth_ratchet.py --base-ref origin/main`: PASS,
  3 modules / ceiling 3, observed main `bd533b7867b1ac3ff4df4213b4d89d5cacb806e9`.
  Main advanced during the read-only investigation; no runtime source is changed.
- `python3 -m unittest discover -s scripts -p test_check_notes_cap.py -v`:
  4 passed, no skips.
- `node --test skills/cogent/tests/homestead.test.mjs skills/cogent/tests/homestead-registry.test.mjs`:
  34 passed, no skips (farm/tree coverage; chest sorting established by source/history).
- After `npm --prefix driver ci --no-audit --no-fund`,
  `node --test driver/test/interface-shapes.test.mjs driver/test/structure-query.test.mjs`:
  27 passed, no skips. Initial run before dependency installation failed module
  resolution; resolved by the documented install, not by changing tests.
- No new module, source behavior, schema or workflow is introduced by this report.
- Not run: full suites, repopt doctor, Java/Paper/Fabric runtime qualification,
  Chromium UI, acoustic tests, live models, paid providers, Mac or other-host checks.
  Offline source/test inspection is not physical acceptance.

## Follow-up recommendations

Schedule focused current-main work for the three retained PRs: RCON disconnect
timer cleanup (355), note-reference guard (368), and surviving broken doc links
with a scoped link-checker (383). Each needs fresh regression evidence and review;
none is approved to merge by this batch. Do not revive obsolete AIDE/Deck engine
paths to recover standalone tests or historical UI features.
