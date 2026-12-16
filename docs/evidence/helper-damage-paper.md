# Paper helper damage qualification

Native Paper 26.4-53, Java 25; adapter source at b271c66d (unchanged in the subsequent capture-only commits). Owned disposable loopback server, normal difficulty. No model inference.

Commands:

    cd adapter && ./gradlew --no-daemon test --tests com.softmax.craftmax.adapter.paper.HelperDamageGuardTest jar
    CRAFTMAX_DAMAGE_PAPER=1 node --test driver/smoke/helper-damage-paper.test.mjs

Results: five Java tests passed; native Paper smoke passed, no skips. Raw native health before/after and untagged direct/arrow positive controls: helper-damage-paper-b271c66d.tap. Protected categories: player, villager, tamed wolf, named cow. Ordinary cow remained damageable by helper. This proves native /damage attribution and cancellation, not AI combat/arrow trajectory.

The six serial real D1b public CLIs also passed (US-OWN-05/07/20, minor/adult), with unchanged complete 791-file source manifests throughout execution. Those original executions remain tested at source b271c66d, artifact ref 668a5d07; prior canonical bytes remain tested at cd72173b. Conflict-only main integration requires fresh canonical executions, never rehashed historical output. Capture command: docs/evidence/reply-filter/d1b-pr625-capture.mjs. Setup: demo/server.sh up with CRAFTMAX_FILL_AREA=true, CRAFTMAX_COLLECT=true, CRAFTMAX_CREATIVE_HELPER=false, CRAFTMAX_INTERACT=false, then its env exports. Roof rates exceeded required 120/optional 150 blocks/min at injected 150ms RTT for both classes.
