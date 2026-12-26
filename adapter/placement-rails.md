# Placement and natural-resource rails

Required invariants:

- Area placement starts bottom-to-top and drains observable supported neighbors. Only `no_support` may be deferred, for at most three bottom-to-top passes; a pass with no writes fails. Claim, reach, inventory, protection, liveness and commit-time snapshot checks remain mandatory on every attempt. Deferred cells never appear as completed/skipped work.
- Fabric work reach (place, dig, mine, smelt, open a container) needs a first-hit sightline from the eye within four blocks. Water doesn't occlude it, as for a player's targeting; collision shapes (also waterlogged blocks) and lava do. A cell covered on all six faces stays `out_of_reach`: open a neighbor first. Observation, containers and pickups still treat water as opaque, and Paper is unchanged.
- Standalone Fabric placement with no explicit state/face auto-attaches vanilla lanterns to a sturdy ceiling and floor torches/standing signs to the first sturdy N/S/E/W wall when the floor cannot support them. Check and commit share the resolved attachment and recheck callback changes. Area primitives and explicit state/face opt out. Semantic `orient` resolves horizontal facing (X wins dominant-axis ties); `ascend` is stairs-only and conflicts with explicit `facing` reject `bad_args`. Paper/client return `unsupported`. Standalone double plants place/dig both halves with the same companion protection and update flags as doors; area primitives remain single-cell.
- Fabric chooses a sturdy non-interactive support before an interactive fallback, within an explicitly requested face when supplied. The native owner-attributed use protection callback still runs. Fabric writes block states directly; it never opens the support's UI.
- Self-overlap is not permission to replace another entity. A single placement gets at most three finite clear-pose attempts, with collision/roam/LOS checks and host ground navigation for walkers. Area hovering prefers a pose outside the remaining shell. Stop/deadline and the final placement check still fence every move/write.
- Fabric log harvesting requires a bounded connected component of at least two logs, an upright ground-rooted log, attached non-persistent leaves, and loaded/claimed natural neighbors. Adjacent trunks, 2x2 trunks and horizontal branches are allowed; crafted/block-entity/persistent-leaf cells or unknown cells deny harvesting. Traversal is capped at 256 logs, 8 horizontal blocks and 24 vertical blocks from the target. An action-local trunk witness is acquired while checking attached natural leaves as well as logs, permitting canopy-first/top-down clearing after its canopy/upper logs disappear; each remaining log still rechecks live neighbor safety. New submissions reset the witness.
- Dirt/stone/etc. under a crafted or unproven log block one or two cells above cannot be dug. Composite clear/collect marks its primitives natural-only, so it cannot eat crafted walls from the top down. Explicit single-block creative demolition of non-log building material remains available, subject to all native protection hooks.

These are conservative shape heuristics, not a player-placement ownership database: an isolated vertical log column landscaped to look exactly like a tree cannot be distinguished from world generation without a host provenance service. Native `mayInteract` and Fabric break/use vetoes remain the host authority for guarded cells; failed heuristics never grant authority. Unknown natural palettes and trees exceeding the traversal bounds are conservatively refused. Sky evidence above the build ceiling is air only when the corresponding top-of-world column cell is claimed/loaded; foreign columns remain unknown.

Suggested verification:

    export JAVA_HOME="$(demo/jdk.sh home)"
    export PATH="$JAVA_HOME/bin:$PATH"
    adapter/gradlew -p adapter test --tests '*AreaWorkTest' --no-daemon
    adapter/fabric/gradlew -p adapter/fabric test --tests '*FabricPlacementRailsTest' --no-daemon

Tests use real native block states on controlled server ports, not a live Fabric client. Core tests exercise three-pass dependencies and no-progress termination; native tests cover roof frontiers, support preference, self-clear, tree/cabin discrimination, persistent leaves and late built-above changes.

Inspiration: `cocraft-coworld-factory/workspaces/mc-body/src/actions.rs` placement passes and `coworld-minecraft/bot/{body,natural-resources,rails}.js` bounded self-clear and anti-grief evidence. No external runtime or dependencies are embedded.