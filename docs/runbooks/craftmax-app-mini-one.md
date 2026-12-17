# CraftMax.app: Mini One routing and native acceptance

## Required Invariant

David authorized `daveey-mini-1` (Mini One) for CraftMax.app native build and GUI
acceptance. Do not ask for host-choice reconfirmation. `daveey-mini-0` is unavailable
and excluded until explicitly restored; never retry, auto-repair or power it on.

Preserve implementation owner `t_651a0891f3504052` / PR #509, its rebased native
build/test progress, and one app writer. Remaining lifecycle/Fabric implementation,
independent review, exact-head required CI, merge and safe deployment remain owned
there. This contract reconciliation does not claim that app acceptance is complete.
Do not generate duplicate work from superseded specs or redispatch native acceptance
onto Linux. Heavy builds do not fall back to David's MacBook Pro.

Authorization chooses the host; it does not bypass TCC, Minecraft login, world
identity, no-destructive-world-action or owned-process safety. Genuine OS consent
and interactive authentication can require the owner. Unknown host selection cannot.

## Suggested Mechanism

1. Read current Aurora CP `/v1/workers` and the app card. Verify worker `mini` is
   online with `macos`/`swift`, not retired/draining/held, and maps to Mini One.
   Cross-check supported tailnet aliases plus a live `hostname`, `scutil --get
   LocalHostName` and `swiftc --version` probe. A generic `mac-mini` host type alone
   does not establish identity. No idle slot is needed to preserve an existing run.
2. If routing is wrong, repair placement through supported control-plane/fleet
   controls, retaining `macos` and a verified machine selector. Preserve active work;
   do not terminate the writer or change unrelated holds. If Mini One is temporarily
   unhealthy, use a concrete health/capability wait scoped to Mini One, not a renewed
   host-choice ask or Linux fallback. Clear only obsolete host-selection waits.
3. Complete remaining Fabric/lifecycle work through supported launcher/runtime
   paths. Verify process/session/config/world/version identity, no duplicate adapter
   connection or capture owner, and single-instance reconnect/relaunch behavior.
4. Retain real native receipts: app launch shows Minecraft + Flightdeck together;
   harmless owner command reaches Flightdeck with delivery acknowledgement; switch
   away/back restores both windows; relaunch creates no duplicates; component loss
   shows disconnected/stale and recovers without command replay; safe shutdown saves
   the world and stops only app-owned services. Exercise permission denial honestly.
   Node mocks, Swift compilation and focused unit tests are not GUI acceptance.
5. Obtain independent cold review, green exact-head required CI and merged SHA
   readback under OPTIMIZE.md's landing gates. Safely install with artifact/commit
   provenance, preserving the running session/world. If already-separated deployment
   exists, link and reconcile it rather than create another app writer. Do not call
   installed acceptance complete without its real receipts.

Repo specs and canonical Kanban state are the source of truth; a comment alone is
not routing repair or merged contract reconciliation. The earlier fleet correction
`t_37216178496f4dbd` / PR #559 remains authoritative for Mini Zero exclusion, but
its candidate-only Mini One language is superseded by the explicit authorization.
