# Tick-local body reflexes

Required invariant: safety and recovery need no model call or wire action. Stop,
work policy, collision, claim and native protection remain final effect fences.
A reflex retains the active action ID, pauses both deadline and follow duration,
revokes its movement-owner token, and resumes from current pose/target/block
observations. Cancellation never resumes an old act. Repeated unsafe conditions
fail the act with `failed/interrupted` after 12 seconds of its own suspension
rather than keeping an action alive indefinitely;
idle safety still runs while host work policy permits it.

Fabric checks lava, fire, low-air underwater and water (treadWater) before task
execution and before cosmetic presence. Short, swept collision-checked maneuvers
own movement while the act is suspended. Walking fall and cosmetic poses cannot
compete with the reflex. Helpers remain subject to existing host invulnerability
and no-gravity configuration; these reflexes do not add survival-player physics.

Walking trips farther than 48 horizontal blocks use stable 32-block leg hints.
Blocked leg endpoints or an unsuccessful first repath fall back to the actual
goal before destructive recovery, so an inaccessible waypoint is not mandatory. After
three seconds without movement, recovery tries repath, unstick, dig, stair/tower
out, and alternate approach, each with a new progress window. Unstick suspends
work for an 800 ms bounded side-step attempt. Exhausting the ladder returns
failed/stuck; the existing mc.stuck event remains a notification. Deadlines still
bound navigation recovery other than the explicit reflex suspension.

Fabric destructive recovery uses BlockWork, simple non-block-entity material,
loaded/claimed/visible/reachable native block checks and owner-attributed break
and use callbacks. It never digs underfoot or into neighboring liquids; terrain
safety is rechecked through mining and after callbacks at the final commit. Stair
scaffolds use carried dirt/cobblestone/netherrack and the existing placement and
inventory commit path (creative hosts retain their existing creative semantics).
No suitable material or protected terrain means skip that maneuver, not bypass
policy. `atOpenSky` uses native sky visibility; bounded `inPit` walks only supported
edges. An uphill cave recovery selects bounded `to_surface` staircase steps and
stops at open sky; it does not inspect unloaded columns or teleport to a heightmap.

Suggested verification:

    export JAVA_HOME="$(demo/jdk.sh home)"
    adapter/gradlew -p adapter test --tests '*TaskRunnerTest'
    adapter/gradlew -p adapter/fabric test --tests '*FabricPresenceTest'

These are deterministic core and native-port mock tests, not physical survival,
client animation or full cave-world acceptance. Inspiration: MIT-licensed
`Softmax-Universe/coworld-minecraft` bot/modes.js and bot/skills/{ladder,surface}.js;
this is a host-ticked Java implementation, not copied Mineflayer execution.
