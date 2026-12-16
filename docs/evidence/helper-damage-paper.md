# Paper helper damage qualification

Native Paper 26.4-53, Java 25; adapter source at b271c66d (unchanged in the subsequent capture-only commits). Owned disposable loopback server, normal difficulty. No model inference.

Commands:

    cd adapter && ./gradlew --no-daemon test --tests com.softmax.craftmax.adapter.paper.HelperDamageGuardTest jar
    CRAFTMAX_DAMAGE_PAPER=1 node --test driver/smoke/helper-damage-paper.test.mjs

Results: five Java tests passed; native Paper smoke passed, no skips. Raw native health before/after and untagged direct/arrow positive controls: helper-damage-paper-b271c66d.tap. Protected categories: player, villager, tamed wolf, named cow. Ordinary cow remained damageable by helper. This proves native /damage attribution and cancellation, not AI combat/arrow trajectory.

Setup: demo/server.sh up, then its env exports.
