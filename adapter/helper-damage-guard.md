# Paper helper-origin damage guard

Required invariant: Paper cancels direct and projectile damage from an entity
carrying the adapter-owned `craftmaxadapter:helper_id` STRING PDC marker to a
player, villager, tamed animal or custom-named living entity. Names, scoreboard
tags and projectile names are not helper authority. Projectile attribution uses
Paper's entity shooter; missing and block/dispenser shooters remain unrelated.

The listener is registered during plugin enable at HIGHEST, ignores already
cancelled events and never clears cancellation. Untagged human/mob damage and
helper damage to ordinary unnamed untamed mobs remain untouched. Other plugins
retain their own protections. This is defence in depth, not an expansion of
`mc.attack` or a replacement for its hostile-only target validation.

Suggested verification:

    cd adapter
    ./gradlew --no-daemon test --tests com.softmax.craftmax.adapter.paper.HelperDamageGuardTest

On a disposable owned Paper server with the current adapter jar and driver deps:

    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_DAMAGE_PAPER=1 node --test driver/smoke/helper-damage-paper.test.mjs

The opt-in test uses `/helper spawn` for actual server-marked helper identity,
Paper `/damage` for native direct/arrow damage, and RCON health before/after for
players, villagers, a tamed wolf and a named cow. A name-spoofing untagged attacker
and its arrow must reduce every protected victim's health; helper damage must
still reduce an ordinary cow's health. Normal difficulty is essential: peaceful
can suppress mob damage independently of this listener. TAP diagnostics retain
the observed health and command result per attempt. This proves native Paper
source attribution and damage cancellation, not projectile trajectory/AI combat.
CI runs it in the existing short Paper smoke job without live model inference.

No block ledger, wire operation, Fabric path, TaskRunner, AreaWork or HelperBodies
change is part of this slice. The broader provenance idea remains unimplemented
here.
