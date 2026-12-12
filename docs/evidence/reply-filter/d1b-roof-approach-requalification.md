# D1b requalification after roof-approach repair

Required invariant: retain six genuine public story CLI executions against the assembled current source, with complete source identities and unchanged assertions. Preserve prior results at their historical source identity; hash-only refresh is not qualification.

Source checkpoint: PR #308, `6cba453d10926ba92c36f5c4463f82b41bcfb8cd`. The AreaWork roof-approach repair invalidated the prior exact-source capture. No story assertion, acceptance threshold or manifest requirement was weakened.

An owned loopback Paper 1.21.8-60 fixture ran on ports 29765/29775/29780 with claim radius 8, survival helper policy, default minor class (each story sets and verifies its authenticated class), and `CRAFTMAX_FILL_AREA=true`. The adapter was freshly built using `demo/jdk.sh home` and `./gradlew --no-daemon --max-workers=2 jar -x test`. Built and deployed jar SHA256 both equalled `6a4401c5e7967cccb414562811beae8d67e5d97a474869985133983a03a5f7c3`.

A temporary capture script serially executed the six real public CLIs using spawnSync with a 390-second per-child bound. It retained actual stdout/stderr/exit/error, verified the entire 709-path source SHA256 manifest before and after each child, and ran the unchanged `checkStoryExecution` validator. All six exited 0, had empty stderr and passed all wire/owner/server views:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Capture interval: 2026-12-11T02:49:52.786Z through 2026-12-11T02:55:56.464Z. Host: Linux x64, Node 22.23.5. Roof blocks/min with real injected 150 ms RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 144.97700251996548 | 216.81794543855173 |
| adult | 142.56937150449613 | 223.97868545065603 |

The six fresh rows were copied byte-for-byte to `d1b-product-stories.jsonl`; SHA256 `12986c7b80a973532f7104cb58179a485464eefe0b4795961afdefc0d88d058e`.

Previous canonical bytes remain intact in `d1b-64e08e4f-product-stories.jsonl`; SHA256 `e22b241cefdec2f0135063b21dd02809c818f5aab44ce852e36be3bed8aaccc5`. All historical source hashes were independently verified against `64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91`, and the existing historical test mechanism now checks that checkpoint. All earlier historical records remain unchanged.

Paper was stopped after capture; all three ports were verified closed. Credentials remained outside Git. These runs prove disposable scripted Paper product paths, not live-model behavior, live Fabric behavior or whole-corpus acceptance. Exact-head cold review and repository CI remain mandatory before landing.
