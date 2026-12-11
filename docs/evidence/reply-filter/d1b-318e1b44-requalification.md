# D1b current-source requalification after owner Stop and direct-build integration

Required invariant: six genuine public CLI executions on the assembled current executable source, unchanged story assertions and complete source identities; historical output remains immutable. Hash-only refresh is not qualification.

Source checkpoint: main `318e1b44f104354ba744d96b676f0e1355dad025`. PR291's original `64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91` capture subsequently drifted at five manifest paths after #290 and #200: Paper HelperBodies/HelperBubbles, driver mcp.mjs/protocol.d.ts and mc.stop.json. This repair changes no product source, protocol, story, policy, census or acceptance threshold.

On Linux x86_64, an owned loopback Paper 1.21.8-60 fixture used ports 30665/30675/30680, claim radius 8, survival helper policy, default minor class and CRAFTMAX_FILL_AREA=true. Each story sets and verifies its authenticated class. The adapter was freshly assembled with pinned Temurin21, `./gradlew --no-daemon --max-workers=2 test jar`: 1010 tests, zero failures/errors/skips. Built/deployed jar SHA256 matched `6cb2d6686550a8d644689f0afc8755e78e634880f848617e8d371a4db8595296`.

A temporary capture runner used spawnSync with a 390-second per-child bound, retaining actual stdout/stderr/exit/error and the complete 709-path SHA256 manifest. It checked source identity before and after every execution. All six children exited zero, with no error and empty stderr; all passed unchanged checkStoryExecution:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Capture ran from 2026-12-11T02:30:47Z to 02:37:00Z. Roof blocks/min at real injected 150ms RTT:

    class   required             optional
    minor   147.89326645888445   218.80945054537742
    adult   142.75399727688495   214.54287104867703

Raw capture copied byte-for-byte to d1b-product-stories.jsonl, SHA256 `d540d672a28ce6535433ab2e44b995497b562ed1750101633316ebd019cd19a6`.
Previous canonical bytes preserved as d1b-64e08e4f-product-stories.jsonl, SHA256 `e22b241cefdec2f0135063b21dd02809c818f5aab44ce852e36be3bed8aaccc5`. The additional historical test row binds them to immutable source64e08e4f using the existing complete-manifest verification mechanism. All earlier historical files and current-source assertions remain unchanged.

Owned Paper was stopped after capture; all three dedicated ports were verified closed. Generated credentials remain outside Git. This is disposable scripted public product-path qualification, not live-model, production, full-corpus or launch acceptance. Independent final-head review, repository acceptance, exact-head CI and supported merge guard remain required for landing.
