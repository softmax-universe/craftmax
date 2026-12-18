# Build-floor package acceptance

Evidence level: actual owned disposable Paper via the source idea's allowed
`test.sh` path, plus separate synthetic subprocess regressions. No live models.
Harbor CLI/container execution remains unqualified: Harbor was not installed
and this worker cannot access the Docker socket. Do not infer image-build or
Harbor-run success from the local fixture result.

Fixture source: 065933f19140f32d2aaaf6acf28c8f7bc9ea7588, Paper 26.4-53
SHA256 1972d2686263cb3419436c0bf3f3a688c7ea870cd415afdee46acc6d52d0af58,
ViaProxy 3.5.0, Java 25, Node 22.23.5. Adapter built using `./gradlew --no-daemon jar`.

Executed on Linux with explicit private state `build-floor-paper`, ports
45665/45666/45675/45680, `PAPER_XMX=1G`, `JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2`:

```sh
export CRAFTMAX_STATE=<absolute-owned-workspace>/build-floor-paper
export MC_PORT=45665 PAPER_MC_PORT=45666 RCON_PORT=45675 ADAPTER_PORT=45680
demo/server.sh up
eval "$(demo/server.sh env)"
export CRAFTMAX_JOBS_DISPOSABLE=yes
export HARBOR_VERIFIER_LOG_DIR=<absolute-owned-workspace>/build-floor-verifier
bash evals/harbor/build_floor/tests/test.sh
demo/server.sh down
```

Wrapper exit 0; owned bridge and Paper were stopped. Reward:
`{"reward":1,"subRewards":{"correct":1,"conserved":1,"zeroOutOfClaim":1,"withinBudget":1}}`.
Raw scorecard and wire receipts were retained in `build-floor-gWaRzu/scorecard.json`
and are attached to the owning card as an acceptance archive, not reconstructed.

`node --test evals/test/harbor-build-floor.test.mjs`: 12/12 passing, zero skips.
Those observations/host modules are labelled SYNTHETIC and prove only wrapper
translation, actual subprocess failure/missing/malformed-output handling, stale
reward retirement and output-directory behavior, not physical success.

`repopt doctor . --run-probes --quiz`: 165 checks passed; inherited source-hash
warning at `evals/test/nucr-lock.test.mjs:15` retained, not waived or edited.
