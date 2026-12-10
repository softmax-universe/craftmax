# D1b current-source requalification after helper bubble and creative-build integration

Required invariant: all six US-OWN-05/07/20 × minor/adult records must come from actual public CLI executions on the current executable tree. Preserve historical output and hashes; never refresh hashes over old output or weaken the manifest, rate gates or independent views.

## Source custody

The executable checkout was frozen at `27c9675640231100e82dc77717f5bbb68ab0f2b3` throughout capture. The old manifest omitted `adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBubbles.java` and had stale hashes for `AreaWork.java`, `BlockWorld.java`, `HelperBodies.java`, `HelperHud.java` and `driver/src/creative-build-job.mjs`. Before capture, the unchanged D1b evidence suite passed six historical tests and failed its one current-source manifest test.

The previous six records are preserved byte-for-byte in [d1b-before-27c96756-product-stories.jsonl](d1b-before-27c96756-product-stories.jsonl), verified against `27c96756:docs/evidence/reply-filter/d1b-product-stories.jsonl`. Historical file SHA256: `4bd49afd7881d062e069c1195b21dad32ab656c27fca5afb03f263e15761d8df`.

The replacement [d1b-product-stories.jsonl](d1b-product-stories.jsonl) contains six fresh executions, each with the complete 703-file source manifest. A temporary capture process used `spawnSync` for each public CLI, retained its actual stdout/stderr/exit, checked source SHA256 before and after each child, and applied `checkStoryExecution` before replacing the current evidence. No story, schema, SDK, adapter, driver or test source was edited by this requalification. Current JSONL SHA256: `982897d8ca8faa0065ec5fabd7d54a01db70dc17f4f9cce51c57364e8e533314`.

## Executed fixture and commands

Dependencies were installed with `npm --prefix minds ci --ignore-scripts`, `npm --prefix driver ci`, `npm --prefix connector ci` and `npm --prefix evals ci`. The pinned Java 21 JDK and Paper 1.21.8-60 were downloaded by the repository scripts. The normal adapter and separate protection fixture were built successfully with:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon --max-workers=2 jar -x test)
```

The owned disposable fixture used `CRAFTMAX_STATE="$TMPDIR/d1b-27c96756-paper"`, loopback `BIND=127.0.0.1`, MC/RCON/adapter ports **29765/29775/29780**, `CRAFTMAX_FILL_AREA=true`, and default survival configuration. An EXIT cleanup trap was installed before `demo/server.sh up`; `demo/server.sh env` was evaluated without printing credentials. The built and deployed adapter jar hashes were independently equal: `6fcb679f5d6eca7ae55ca630f1804f39e9ff27271d130fb188cad49591099e05`.

Actual CLI commands, in order:

```sh
node evals/stories/run.mjs --id US-OWN-05 --data-class minor
node evals/stories/run.mjs --id US-OWN-05 --data-class adult
node evals/stories/run.mjs --id US-OWN-07 --data-class minor
node evals/stories/run.mjs --id US-OWN-07 --data-class adult
node evals/stories/run.mjs --id US-OWN-20 --data-class minor
node evals/stories/run.mjs --id US-OWN-20 --data-class adult
```

All six exited **0**, with empty stderr, null process error, exactly one passed story and one passed summary each, zero failures/skips, and wire/owner/server transcript views. Observed CLI elapsed seconds were respectively **164.891, 158.871, 13.387, 12.690, 2.904, 2.654**.

Roof200 measurements at unchanged **150 ms added RTT**, including the final shown completion receipt:

| Owner class | Required blocks/min (floor 120) | Optional blocks/min (floor 150) |
| --- | ---: | ---: |
| minor | 144.29876417338917 | 223.98438724294869 |
| adult | 151.87427385072473 | 224.1147685490384 |

Both roof modes retained exact cells, inventory conservation, shown receipts and independent server assertions. Collection and owner-transfer stories retained their original product-host and independent-view assertions.

## Verification and limits

`node --test evals/test/d1b-product-evidence.test.mjs` passed **7/7**, with zero failures, cancellations or skips; actual TAP is retained in [d1b-27c96756-evidence.tap](d1b-27c96756-evidence.tap). This includes all six historical checks and the unchanged complete-current-source assertion.

The owned Paper PID 653861 was stopped after capture. All three dedicated ports were subsequently verified closed, and the state PID file, RCON secret, adapter token and generated credential-bearing `server.properties` were removed. No secrets are retained in these evidence files.

Installation reported existing moderate dependency audit findings and a connector AIDE Node >=24 engine warning under Node 22.23.5; neither blocked the six story executions. No dependency changes were made. Java tests were deliberately excluded from the artifact build; no full Java/evals, fast-gate, CI or production qualification is claimed. This is scripted/recorded disposable reference Paper evidence, not live-model inference, creative-build end-to-end acceptance, production-host clearance or launch-scale proof. No push or merge was performed.
