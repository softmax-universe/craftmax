# CraftMax.app native qualification status

Required invariant: mock/native callback proof is not Minecraft/world, real command,
layout, authentication, or safe installation acceptance. Do not merge PR #509
until its remaining acceptance and exact-head CI pass. Never relabel historical
Paper captures as current executions.

## Verified execution (2026-12-14)

Source: `586c4d7338ba53259e9632785697634117ec8a87`.
Fresh supported remote Mac discovery reached an arm64 macOS worker with Swift
6.4.2. No build or installation ran on the owner's MacBook Pro. Retired capacity
was not contacted. The worker checkout matched the exact source above.

Commands actually executed on that worker:

    bash examples/macos-app/build.sh
    bash examples/macos-app/probe/instance-probe.sh
    bash examples/macos-app/probe/identity-probe.sh
    bash examples/macos-app/probe/native-probe.sh
    bash examples/macos-app/probe/services-probe.sh

Results:

- AppKit/WebKit import check and native app package succeeded (ad-hoc signing).
- Twelve concurrent instance contenders elected one owner and eleven duplicates;
  lock reacquisition passed. The deliberate invalid-parent fixture emitted its
  expected Cocoa error, followed by `INSTANCE PROBE PASS`.
- `IDENTITY PROBE PASS`: twelve incarnation/path/window assertions.
- Native WK fixture sequence: starting, disconnected, ready, disconnected with
  one pending command, ready, disconnected; duplicate launch check passed.
- `SERVICES PROBE PASS`: occupied port refused, world pin checked, duplicate
  start suppressed, owned fixture children saved/stopped, fixture level.dat unchanged.
- Existing deprecated AppKit activation-option warning remains; build exit was 0.

Portable execution at the same source:

    node --test examples/macos-app/test/*.test.mjs \
      examples/flightdeck/test/workspace-bridge.test.mjs \
      examples/flightdeck/test/workspace-observation.test.mjs
    python3 scripts/file_size_ratchet.py --base-ref origin/main

All 28 focused tests passed; size ratchet passed (1,997 covered sources).

## Unmet native acceptance

These probes use fixture pages/processes, not a real Minecraft session. They do
not establish a harmless real owner command rendered in Flightdeck, real game
window layout/activation restore, real component-loss recovery, real world
save/stop, or owner-MBP installation. The installed supported Minecraft Launcher
was running on the worker, but no running Minecraft game was observed. Launcher
account-file existence was checked only as metadata; credentials were not read.
No authentication completion is inferred.

The SSH diagnostic context reported one online display and Accessibility trusted,
but `CGPreflightScreenCaptureAccess()` was false and `screencapture` failed with
`could not create image from display`. This is evidence about that SSH diagnostic
context only, not proof that every installed GUI capture app lacks consent.
No TCC grant, reset or bypass was attempted. Native launcher window enumeration
succeeded; it exposed no usable content for completing game-launch acceptance.
Alternate supported Mac discovery encountered authentication denial on two hosts
and connection timeout on another. The owner's MBP was not used as a fallback.

Suggested mechanism: use a freshly eligible authorized Mac with a supported GUI
control/capture route and legitimate launcher login; if real OS consent/login is
needed, request only that action. Reuse an already authorized GUI identity before
asking for a new Screen Recording grant. Keep the existing game/world untouched.

## Independent current CI blocker

GitHub job `151817160229` (run `49335750978`) and this targeted local command
both failed:

    node --test --test-name-pattern='^D1b retains exact-source product executions' \
      evals/test/d1b-product-evidence.test.mjs

The assertion at `evals/test/d1b-product-evidence.test.mjs:163` reports a source
hash mismatch for `adapter/src/main/java/com/softmax/craftmax/adapter/core/AreaWork.java`.
That file's last change is main commit `8d69d382` (#569), not a PR #509 delta.
The canonical capture file is also byte-identical to the PR base (SHA-256
`c3ec5d411d9c0796d70eb091a147c58e0e69ac37cdab6926d7213e99a40f596f`).
Thus rebasing did not requalify those recorded executions. Refreshing their hash
fields, skipping this assertion, or weakening the required aggregate is invalid.
Actual six-CLI current-source Paper executions must pass before replacement.
The previous run reported two failed US-OWN-05 executions; those are not passing
evidence and their cause remains unresolved here. No Paper data was fabricated.

## Bounded portable follow-up (2026-12-14, after 19:31 UTC)

At production source `586c4d73` (documentation head `9d5d1c15`), all 28 focused
app/workspace tests passed again. Added three UI regressions that inject the shared
backend `turn.ack` and `chat.message` seam, labelled Deck, in-game and PTT: admission
is observed before rendering, no rendered receipt is emitted before the held DOM
frame is flushed, and a reconnect snapshot performs no POST. All 31 focused tests
then passed, with zero skips; source-size ratchet and `git diff --check` passed.
These tests do not execute those ingress transports, audio, or a real game.
No production code, world, launcher, credentials or TCC settings changed.

The previously unavailable Factory job log is now readable: job `151829748480`
(run `49339300426`) fails at `examples/coglet-companion/src/guests.rs:634`, test
`product_observations_retain_one_runtime_without_reopening_history`. Its measured
median is 63.872508 ms against the existing 50 ms bound (first median 42.59,
last median 87.07); 20 other Rust tests passed. That file is unchanged by this PR.
This diagnoses the observed failure, not a successful rerun or permission to relax
the bound. Preserve it for the companion owner; no threshold or workflow waiver.

The AreaWork exact-source regression now has an existing source-owner repair PR:
[#590](https://github.com/softmax-universe/craftmax/pull/590), observed open at
`4f7372b37ebc210a969da6b769dd93ce69331a3f`. Its author reports six real serial CLI
captures. That report is not this card's verification, and neither an open repair
PR nor its proposed captures make #509's required CI green. Integrate only after
landing and rerun exact-head checks; never refresh evidence hashes here.

PR #509 remains open and unmerged. This report records partial execution evidence,
not an approval or completed acceptance.

## Mini One bounded continuation (2026-12-15)

Recovered source `d271fd8f008eb09f60341c32f3a404ca0af65969` on the authorized
macOS worker (live hostname `daveey-mini-1`, Swift 6.4.2 arm64). Native package
build and all 31 focused app/workspace tests passed. No MBP build or install ran.

A strengthened native WK probe removes the periodic health tick between command
admission and rendering. Before the fix it failed, observing `ready 0` without
any intervening `disconnected 1`: the native message handler updated its pending
set but did not update visible health until another health event arrived.
The handler now invalidates Ready immediately on admission, publishes the pending
count, and waits for fresh workspace health after rendering. With the same probe,
the rebuilt app observed:

    starting 0, disconnected 0, ready 0, disconnected 1,
    disconnected 0, ready 0, disconnected 0
    single-instance OK
    PROBE PASS

The probe ran via the installed authorized GUI identity, holding the shared GUI
lock. Fixture-owned processes alone were stopped by the probe. This is native
WKWebView regression evidence, not a real-game command or world-save receipt.

The supported Minecraft Launcher was brought forward and captured through that
same authorized GUI identity. Its active Microsoft panel asks to sign in to
continue to Minecraft, with an empty account field. A real launcher login is
required before real-game acceptance; no credentials, account files or TCC grants
were read or changed. The app was not installed over an existing user session.

Current exact-head CI is not green. Demo job `152739928807` now reports a
`HelperBodies.java` exact-source capture mismatch (expected `6f594b29…`, actual
`3639f18b…`). Unlike the historical AreaWork mismatch above, this branch DOES
change HelperBodies.java to expose observed world identity. Therefore #590 does
not resolve this new invalidation: the six actual current-source Paper CLI
captures must be requalified, not hash-edited. Flightdeck job `152739709055`
also fails `s9-steering` at `skill survives live SSE`; Factory was cancelled.
None is waived or counted as passing. Required remaining work includes these
checks, independent review, real owner-command/render/layout/recovery/save-stop
acceptance, merge readback and safe MBP installation.

## Mini One continuation (2026-12-17)

At source `6e9ed6ad596d88fc6dee7d54b754c5a8d610922a`, rebased onto
`fddcb82d`, the native app package built on daveey-mini-1 (Swift 6.4.2).
The focused Node run passed 31 tests; the send-site census passed 54 tests.
The frame-bound receipt regression also passed after explicitly holding the
animation callback: SSE admission alone does not emit a rendered receipt.
Reviewed new app module census entries and refreshed their package snapshot;
upstream connector/evals invocation drift was separately reconciled.
`cargo check --locked -p craftmax-coglet-companion`, size ratchet and diff checks
passed. Companion formatting was corrected without retaining unrelated changes.

Native instance, identity, owned-service and WKWebView probes passed. The WK probe
ran under the shared GUI lock and observed starting/disconnected/ready, pending
command invalidation, reconnect and stale-stream states; duplicate launch passed.
The service probe verified real fixture process shutdown with `save-all flush`
and `stop`, leaving the fixture world marker unchanged. These remain fixture
proofs, not real Minecraft acceptance or an installed user-world save receipt.

PR #509 exact source has passing macos-app, macos-ptt, driver-unit,
repopt-hygiene and numerous other checks, but is not green overall. Evals-unit
job `154094979361` failed. Local reproduction after `npm ci --prefix evals`:

    node --test evals/test/d1b-product-evidence.test.mjs

fails the current-source test at line 159 (`complete reviewed source manifest`).
Its canonical captures also have source-hash drift, including this branch's
HelperBodies/adapter wire/protocol changes and inherited AreaWork/TaskRunner
changes. Requalify the six real CLI executions at final source; do not edit
capture hashes or weaken assertions. The first local attempt lacked the yaml
dependency; that setup error was resolved before the actual assertion failure.
No captures were modified. No cold-review approval is claimed.

Both implementation and safety refs were published at `6e9ed6ad`. Real launcher
login, owner-command delivery, game-window restore, real recovery/save-stop,
independent review, required CI, merge and safe MBP installation remain unmet.
The historical launcher-login observation above was not reverified this run.
No user world, credentials, TCC grant or MBP installation was changed.
