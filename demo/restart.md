# Disposable restart parking

This opt-in reference fixture keeps one owner's vanilla connection to Velocity
open while its owned Paper backend restarts. PicoLimbo is a parking lobby, not a
helper runtime. This is not a production restart plan or a generic recovery
engine. No live model or tick-control hooks are used.

    npm --prefix driver ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon --max-workers=2 test check jar)
    CRAFTMAX_RESTART_DISPOSABLE=yes node --test driver/conformance/restart.test.mjs
    node --test driver/test/restart-profile.test.mjs

Manual use (disposable world only):

    export CRAFTMAX_RESTART_DISPOSABLE=yes
    export CRAFTMAX_RESTART_STATE="$HOME/.cache/craftmax/manual-restart"
    demo/restart-profile.sh up
    eval "$(demo/restart-profile.sh env)"
    # Join 127.0.0.1:$VELOCITY_PORT, not the backend/owner bridge.
    demo/restart-profile.sh restart-paper
    demo/restart-profile.sh down

`up parking` starts only Velocity and PicoLimbo, for unavailable-backend checks.
`status`, `env` and `down` need no startup opt-in. Always run `down` after manual
use. Logs and disposable world remain in the state directory for inspection;
remove that directory only after teardown. Never point this profile at a live
world. Do not rebuild the adapter jar during a run: startup snapshots it.

Required invariants

- All six listeners remain on 127.0.0.1. Offline/no-forwarding Velocity is not
  production authentication. `RESTART_BASE_PORT` (default 28665) selects the
  owner bridge at base, native Paper at +1, RCON +10, adapter +15, PicoLimbo +50
  and Velocity +200. The stack reuses `server.sh`'s pinned ViaProxy owner bridge.
- Velocity 3.5.1-615 and PicoLimbo v1.5.2+mc1.21.8 are checksum-verified on
  download and cache reuse. Java/Paper/ViaProxy reuse the demo's pinned tooling.
  The manifest and exports carry token/password file paths, never secret values.
- Before backend shutdown the readiness marker is removed. Rejoin needs both
  the marker (written only after backend startup readiness) and a successful
  backend ping. A missing marker or unavailable backend leaves owners parked.
- Parking does not preserve action authority. Disconnect cancels the old task;
  after owner rejoin the caller rediscovers the same logical body, reconciles
  fresh inventory/state, and explicitly starts NEW work. Never resend uncertain
  mutations, synthesize receipts, or interpret an old checkpoint as authority.
- The conformance job takes known stock, restarts during movement, reconciles
  current state, then stores via a new action. Independent RCON container/world
  checks must show conservation and no duplicate effects. Physical failure is
  failure, not a mock pass. This does not qualify kill/crash recovery, production
  continuity, arbitrary job persistence, connector replay, Fabric, or AuthMe.

Suggested mechanism

The fixture-owned plugin redirects Paper kicks to PicoLimbo and polls readiness
once per second. Existing adapter persistence owns logical helper identity and
held inventory; the plugin has no helper/mutation API. Launch failures tear down
the processes already acquired. Teardown is bounded and idempotent; conformance
registers it before launching anything and retains logs/world for diagnosis.
PicoLimbo does not send terrain, so its unavailable-server check observes an
actual protocol play login, not Mineflayer's terrain-dependent spawn event.
