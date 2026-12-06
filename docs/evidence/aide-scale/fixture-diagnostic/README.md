# Fixture diagnostic — not capacity evidence

Source: craftmax exact head 5735278c1a0d9decee01753ab09a0ad1199ba4d7 (merged in PR153 as 04ffe7c472e6f94802df90c6fb54b9ec444e119b).
Host: shared hermes-worker-a4; disposable Paper 1.21.8. No AIDE backend or provider/model. This diagnostic isolates existing ReferenceAdapter setup, instruction/reset and teardown. It is NOT an isolated-instance 100/300 result.

Command, from craftmax after npm --prefix driver ci; npm --prefix evals ci; JAVA_HOME=$(demo/jdk.sh home); adapter ./gradlew jar; disposable server up on 28665/28675/28680:
  eval "$(demo/server.sh env)"
  AIDE_SCALE_DISPOSABLE_WORLD=yes node docs/evidence/aide-scale/fixture-diagnostic/profile.mjs 18 fixture-profile18.json
  demo/server.sh down
The instrumentation wraps existing async methods and records duration/outcome without changing their implementation or server rules. Two runs completed, 10 and 18 real clients. Both servers were stopped.

18-client run: status complete; wall 15145.608228ms. Setup open 6592.28ms; admission 18 instructions 8506.93ms (median 449.95ms, max 709.23ms). Of admission time, awaited mc.goto resets consumed 7195.18ms (18 calls; median394.67ms, max440.65ms); 54 RCON setblocks consumed692.29ms. Teardown46.21ms. 10-client run completed in9365.23ms; 10 awaited reset gotos total3941.58ms, median384.03ms.

Confirmed structural serialization: run.mjs lines150-164 awaits reference.instruction before offering each next helper; reference.mjs lines74-81 awaits RCON resets, physical mc.goto reset, then owner chat receipt. At300/minute the offered spacing is200ms. Observed small-run serial preparation already exceeds200ms per instruction, without AIDE. This demonstrates a fixture admission bottleneck independently of backend saturation. It does NOT explain the prior 22-minute 300-owner setup or establish its server/client attribution.

Recommended in-scope next slice: bounded parallel preparation/admission across distinct helpers, preserving one job per body, original due timestamps and queue latency, actual owner chat / correlated reset / three-view assertions, existing32 active-job cap, unchanged backend/adapter/rules. Add per-stage setup/admission/teardown durations and hard bounds to preserve evidence on timeout. Do not erase old failure, relabel runtime latency, or increase the stand-in bar. Reproduce/audit fresh2-helper smoke, then complete100/300 on an isolated16-core SMT-off host.

PR153 is evidence-only and merged; #43 remains open with design pass/fail and launch-row AC boxes unchecked. Fresh premerge driver469/469; adapter302/302; doctor94 PASS. Current placement is worker-a4 and aws.write.hermes remains approval/once900s (fresh scopes), unlike hub auto-tier. No provisioning or approval request was made in this run; previous rental cleanup is confirmed by hub comment34242.
Raw duration rows: [10 clients](10.json), [18 clients](18.json). Instrumentation: [profile.mjs](profile.mjs). Inclusive fixture timings contain their nested method timings; do not sum overlapping categories. Raw records retain original output paths in the profiler invocation only; all observations are operator-owned fixture data.
