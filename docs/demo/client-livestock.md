# Native player livestock profile

Required invariants

- `mc.feed` and `mc.breed` are opt-in player capabilities, not Paper helper capabilities. They are advertised only with an enabled native implementation. Paper claim rules are unchanged.
- Args are exactly `{animal: "cow" | "sheep" | "pig" | "chicken" | "rabbit"}`. Feed confirms one adult; breed confirms two distinct adults entered love mode. Neither promises an offspring.
- Restrict to stationary survival actors, safe carried hotbar food, unnamed adult farm animals, ordinary perception, line of sight and 2.75-block reach. No navigation or extra block/inventory mutation authority.
- Recheck survival mode, target identity, policy over actor/target volume, deadline, and cancellation before actual native packets, including after async look/equip. Select a sufficient safe hotbar stack even when earlier matching inventory stacks are ineligible. Confirm inbound status 18 plus exact selected-slot food decrement. Uncertain sent effects fence actor reuse.

Suggested verification mechanism

Run `node --test driver/test/client-survival-livestock.test.mjs driver/test/schema.test.mjs` after installing driver dependencies. The tests cover strict schemas, capability gating, native pair preflight, policy/deadline/identity races, packet fields, physics and uncertain-outcome fencing.

For physical evidence, build the unchanged adapter jar, start an owned disposable loopback Paper through `demo/server.sh`, export its `env`, then run:

    CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=/absolute/pinned/coworld node driver/spike/client-livestock.mjs

The pinned upstream is enforced by `client-adapter/upstream.mjs`. Never run this reset harness on a persistent world. The actor uses pinned upstream Mineflayer; the observer and independent RCON reads do not manufacture actor metadata or inventory.

Verified physical run: Paper 1.21.8 build 60, upstream 5effc0c6668f554775ab3b50255d4ef414305e9a. Five feed species and a distinct cow pair passed native status/inventory and independent RCON checks. Replayed action IDs caused no second consumption. Policy revocation, Stop and deadline at final look sent no feed, and subsequent reuse fed successfully.
