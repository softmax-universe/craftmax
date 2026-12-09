# Neutral harness / CraftMax ownership acceptance

Required invariant: Minecraft behavior, prompts, actuator documentation and
Minecraft-specific test oracles belong to CraftMax. The v4 harness supplies only
generic AIDE discovery, pull, act, subscribe and unsubscribe. There is no native
Minecraft tool fallback and no regex intent routing.

The runtime removal already landed in aide-harness-v4#18. CraftMax#120 restores the
Command Deck on the app side (merge `5fd43fa74f6f02a4b6cfe2c725ac364dca658996`).
The final boundary guard/neutral fixtures live in aide-harness-v4#22; this document
and the app-specific regressions are its CraftMax counterpart. `connector/aide2.mjs`
owns the hello guide, complete schemas, live body/owner discovery, bounded follow,
query/read-only separation, part-planned builds and receipt interpretation.

Suggested verification mechanisms

1. Use an authorized sibling `aide-harness-v4` checkout at the linked guard change.
   Install its controller/speaker dependencies with Node >=24.12. The harness CI
   runs `node scripts/check-domain-boundary.mjs` before tests. Only the policy file
   contains banned names. The immutable actor-model document is hash-pinned, not
   a mutable documentation exception. No private harness sources are copied here.
2. Run the app-owned boundary negative controls:

       AIDE2_HARNESS_V4=/absolute/aide-harness-v4 node --test connector/test/harness-boundary.test.mjs

   This fails against pre-guard main, checks the real integrated tree, and injects
   each prohibited spelling and a forbidden filename in an isolated fixture. It
   also rejects mutation of the frozen historical document.
3. For the physical acceptance, provision a fresh owned loopback Paper fixture
   with optional fill enabled, then run the real deck and v4 Speaker:

       npm --prefix driver ci
       npm --prefix connector ci
       npm --prefix minds ci --ignore-scripts
       export JAVA_HOME="$(demo/jdk.sh home)"
       (cd adapter && ./gradlew --no-daemon jar)
       CRAFTMAX_STATE=/absolute/disposable-state CRAFTMAX_FILL_AREA=true demo/server.sh up
       eval "$(CRAFTMAX_STATE=/absolute/disposable-state demo/server.sh env)"
       AIDE2_HARNESS_V4=/absolute/aide-harness-v4 node --test connector/paper/command-deck.test.mjs
       demo/server.sh down

Proof boundary

The physical test drives follow/goto/stop through the deck HTTP controls and a
build through deck chat, the real Speaker's generic AIDE tools, actual Controller,
relay, Aide2Bridge and Connector. Pi RPC decisions are a deterministic test tape,
not live inference or evidence of natural-language model quality. The preload is
fixture-only: it replaces only the sandbox's model transport, never app dispatch,
receipts or world observations. Unknown fixture requests fail rather than make a
provider call. CI uses no live model. Public CI cannot fetch the private harness;
the authorized cross-repo checks are explicitly opt-in, not counted as default
suite passes. The harness itself enforces the boundary in its own hosted CI.

Admission is not completion. Physical assertions require terminal adapter receipts,
actual owner tracking, stationary position after Stop, goto position, two changed
build cells with no skips, independent owner/RCON views of both blocks and an empty
helper hand. The setup driver is closed before the real Connector starts. RCON is
used only for setup and independent observation, never helper actions. Owner-only
text safety remains active in the unmodified Command Deck launcher.
