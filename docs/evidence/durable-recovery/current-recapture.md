# Current-source recapture and integration

Part of #56. This is not final approval or full idea acceptance.

Independent cold reviewer sa-0-b067662f reviewed exact dd1e19b129cf9bd242c42e9af1eda8e9edc09bc5: REQUEST_CHANGES. No new code defect was reproduced. The reviewer verified all historical coverage hashes and 540 unique diagnostics, but required a complete physical recapture after the behavior-changing ba3b9a1f admission/cancellation repair. Historical coverage is not current-source acceptance.

Reviewer actual execution: recovery-runtime22/22, family reducers431/431, driver963/963, readiness5/5, selected safety/replacement12/12, doctor98. Initial combined guarded command timed out180s and incorrectly guarded loopback readiness; that attempt was not a pass. Readiness was rerun unguarded and full recovery runtime passed324.9s. Oversized receipt fenced/discarded uncertainty; changed-custody disk reopen refused mutation. No physical trials were operated by this reviewer.

Hosted repopt on8fb59ab6 failed the worker-note character estimate4157>4000. Removed an exact duplicate gate note and compressed this leaf's note: local hosted estimate3605 and doctor98 passed. Commit dd1e19b1 contains that note-only repair.

GitHub then reported dd1e19b1 CONFLICTING/DIRTY against main7886291e5d97d18fbed9f22972d46e9dd2acfdf3. Integrated it as91d5dfb354226fd1093732e30942b666038d24a6; local merge retained both census identities and incoming source/docs. Post-merge notes estimate3771 and doctor98 passed; remote head read back91d5dfb3/MERGEABLE. The recovery runtime remains ba3's hash3025a0af9ae6331b817e7e18a22776f4336f39eb2dc9e99ee60f826157cc7530.

## Resource-failed attempts, not acceptance

Nine concurrent Paper fixtures exhausted this worker's cgroup pids.max512 (observed pids.current511, pids.events.max259). Logs show EAGAIN/native-thread/fork failures. This was measured in the actual worker scope, not inferred from RAM/CPU counts. Initial dd1 attempt and first91 attempt were terminated/failed; all owned27 ports were verified connection-refused before proceeding. Their raw partial TAP/logs are retained, not relabelled whole-command passes.

The retry uses at most five Paper fixtures with JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 and PAPER_XMX=1536M, distinct40565/75/80 through40965/75/80 and distinct disposable state. No test deadline/assertion or source behavior was changed. Current recapture source and hashes live in matrix-91d5dfb3/source-hashes.json; exact trial coverage is enumerated in its coverage.json. Successful individual diagnostics are distinct from a completed whole command. All original acceptance boxes stay open pending required evidence; the archived scale card is not a300-helper pass.

## Checkpoint outcome

Current-source recapture is148/540 unique successful diagnostics, NOT a full matrix. Five whole commands pass: build drop/restart, haul restart, mine drop/restart. Additional successful ranges: build SIGKILL trial0; haul drop all except zero-based4; come and give restart0..13. All remaining ranges are explicitly listed in coverage.json; verify.py reparses the TAP and requires a successful local baseline. Historical540 remains historical.

Failures remain unresolved: haul drop zero-based4 and later come/give restart batches exited1. Raw TAP and command/server logs are retained; diagnose the actual failure before rerunning those missing ranges, rather than declaring all failures resource-related. Build/mine wrappers and guarded serial minds were terminated for the run budget; they are not whole-command passes. All27 owned ports were verified closed at cleanup.

Post-integration local driver default run962/969 (7 failures); first serial968/969 (guard cancellation cleanup budget); final serial964/969 (guard cancellation, three missing-connection runner tests, delay/throttle timing). A focused client-guard rerun passed unchanged. Do not claim the full local driver gate passes. Initial integrated guarded minds999/1001 (two CLI subprocess status assertions); subsequent serial run was budget-terminated. Full local minds must be rerun without concurrent Paper startup. Adapter bounded rerun BUILD SUCCESSFUL2m38s,454JUnit/26XML zero failures/errors/skips. Initial integrated Gradle process was stopped after remaining silent under saturation.

Hosted exact91d5dfb3 was separately green: wait_for_ci.py --once exited0, including demo47567258446, repopt47567258233, image47567258295, villager47567258232 and timeout47567258253. This does not replace required diagnosis/local gates or final-head review. Paginated reviewThreads query returned zero threads. No final exact-head approval exists. Logs are losslessly compressed under run-logs; evidence-only commits afterward require fresh exact-head CI/review before merge.
