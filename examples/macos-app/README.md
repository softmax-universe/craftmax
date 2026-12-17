# CraftMax.app (native Mac workspace)

Native AppKit shell that shows the existing Flightdeck UI (unchanged, in a
`WKWebView`, loopback origin only) next to the external Minecraft window and
reports honest lifecycle state. Source lives here; the macos-ptt files are
integration anchors only.

## Native workspace (this PR): verified reconnect + opt-in persistent services
- Single instance uses a process-held `flock` (never unlink the lock inode), so
  concurrent cold starts elect one owner. Dock reopen / activation restores the
  deck and arranges the selected Minecraft process beside it only when executable
  path, OS launch time and Minecraft window title match the selected incarnation.
- Layout uses Accessibility only for the external Minecraft window, via the
  standard `AXIsProcessTrustedWithOptions` consent prompt. Denied, missing,
  ambiguous or minimized windows produce an explicit status; Flightdeck stays usable.
- Identity: `workspace.json` (`CRAFTMAX_WORKSPACE_CONFIG`) pins owner, helper
  body, world, adapter URL, adapter-token fingerprint and version. The app
  reconnects only when Flightdeck reports the same identity (`examples/flightdeck/run.mjs`
  stamps `view.workspace`). `world` must be the selected world's observed UUID,
  not an environment label. Paper uses the native world UID. Fabric derives a
  dimension-specific UUID from an adapter-owned `craftmax-world-id` in the actual
  server save root and the helper's native dimension. It survives server restart;
  a copied save retains identity (not exclusive process ownership). Invalid files
  fail closed and are never replaced; no level data is modified.
  Preflight and Ready also require that UUID from the
  helper's authenticated `mc.state.world_id`, plus version/session from the
  current Connector hello (`world_identity_v1`, negotiated only when a world is
  selected). Old adapters without world UUID support stay disconnected;
  configuration echo cannot establish readiness.
  A listening port alone is never Ready (`session.mjs`, `ownership.mjs`).
- A native HTTP preflight with redirects refused checks the selected configuration
  before loading executable Deck content. A document-start fetch fence refuses
  page mutations before stream verification and after mismatch/loss/staleness.
  It supplements (never replaces) the Deck backend's owner/custody admission.
- Ready requires adapter connected + runtime ready + `coglet` mode + owner/helper
  binding + live UI stream snapshots (`health.mjs`). Stream silence >15 s is `stale`.
- Command delivery: the Flightdeck page (`workspace-bridge.mjs`) posts `admitted`
  on chat admission/`turn.ack` and `rendered` only after DOM insertion. An
  admitted-but-unrendered command makes the app `disconnected` (never healthy)
  and commands are never replayed on reconnect (`commands.mjs`).
- Supported command routes: Flightdeck `/api/chat` (Deck), in-game owner chat
  and PTT (both land in the same chat feed and are acknowledged by the same
  rendered-receipt). PTT stays owned by `macos-ptt`; this app never captures audio.
- Default reconnect mode owns no processes: quit leaves existing services and Minecraft running.
- Optional `services` configuration starts an already installed server in its existing
  directory (`javaExecutable -jar serverJar nogui`) and the supported Flightdeck
  `node examples/flightdeck/run.mjs` entry point, which owns the one Connector/runtime.
  The app refuses any occupied configured game/adapter/Deck port rather than adopting
  an unverified service, never runs the disposable demo, and never creates or replaces
  a world. `server.properties` must explicitly pin `server-ip=127.0.0.1`, the selected
  `server-port` and plain `level-name`; the existing world must contain `level.dat`.
  Minecraft retains its own save lock. Startup preflight retries for up to 120 seconds;
  only authenticated identity plus live stream can establish Ready.
- Quit sends SIGTERM only to its own live Flightdeck child (normal supported teardown)
  and sends `save-all flush` then `stop` to its own server console. It waits for both
  children to exit and never force-kills on a timeout. External services, game and PTT
  remain untouched. A server that refuses to stop keeps shutdown pending honestly.
- If no game PID is selected, optional `launcherBundleId` opens installed Mojang or
  Prism launcher through NSWorkspace. Authentication/profile selection stays there;
  it does not claim to auto-join or identify the resulting game process.
- `CRAFTMAX_STATUS_FILE` mirrors the visible status as JSON for acceptance probes.

## Tracked follow-ups (not in this PR)
- Automatic selection of a newly launched game incarnation and actual game/Deck
  side-by-side acceptance still require native qualification. Opening a launcher
  is not proof that Minecraft joined the selected world.
- Partial external sessions are deliberately not auto-filled: start missing components
  through the installed session, then Retry. Unknown listeners are never replaced.
- Install on the owner's MBP preserving the running session (post-merge deployment card).

## Build / verify (macOS only; use an authorized Mac worker)
    bash examples/macos-app/build.sh                # package + device-free --check
    bash examples/macos-app/probe/native-probe.sh   # loopback mock-page lifecycle probe (no TCC)
    node --test examples/macos-app/test/*.test.mjs
