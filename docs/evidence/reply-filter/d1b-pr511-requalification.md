# D1b current-source requalification for client-adapter block evidence

Required invariant: six actual public story CLI executions retain unmodified
stdout/stderr/exit and a complete source manifest; old executions are not rehashed.

PR #511 changes `driver/src/protocol.d.ts` and `spec/v0.1/events/mc.state.json`,
so its prior canonical capture failed the current-source assertion. The prior
Fabric-flight capture remains byte-for-byte in Git at
`f3ccd9b3:docs/evidence/reply-filter/d1b-product-stories.jsonl` and is checked as
historical evidence by `evals/test/d1b-product-evidence.test.mjs`.

On executable tree `7f39b067` (main `1e5176ff` integrated), a freshly built adapter
ran on isolated owned Paper 26.4 / ViaProxy 3.5.0, loopback ports
28665/28666/28675/28680, with fill-area enabled. No live model was used.
`d1b-pr511-capture.mjs` serially ran the unchanged public commands:

    node evals/stories/run.mjs --id <US-OWN-05|US-OWN-07|US-OWN-20> --data-class <minor|adult>

All six exited 0 with empty stderr and passed `checkStoryExecution`. The complete
790-file source snapshot was equal before and after each process. Wall seconds
(minor / adult): US-OWN-05 169.536 / 165.748; US-OWN-07 14.669 / 12.876;
US-OWN-20 2.628 / 2.497. Actual rows were promoted unchanged to
`d1b-product-stories.jsonl`; the source manifest was not edited after capture.
Paper and the owner bridge were stopped after capture, with all four ports closed.

## Main reflex integration requalification

After integrating main `d405e1cc`, the combined executable tree needed fresh
captures: the old PR capture predates reflex/navigation changes, while main's
capture predates this PR's state schema. Historical tests retain both original
source identities (`7f39b067` from `c5430eaf`, `dcf220bf` from `d405e1cc`).

Six actual serial CLI executions on the combined tree, using the freshly built
adapter, Java 25, and disposable Paper 26.4 on the same isolated loopback ports,
passed with empty stderr and unchanged 790-file manifests before and after each.
Wall seconds (minor / adult): US-OWN-05 168.326 / 166.232; US-OWN-07
13.214 / 12.670; US-OWN-20 2.545 / 2.803. The real output was promoted
byte-for-byte; no historical output was rehashed. Two failed setup attempts
(missing minds dependency, then fill-area disabled at server startup) were
retained separately and are not qualification evidence.

## Conflict-only integration with main 6679c6de

After retaining main's observer wiring and this PR's placement evidence, six
fresh serial public CLI executions passed on the merged source with 794-file
manifests unchanged throughout. Wall seconds (minor / adult): US-OWN-05
166.307 / 164.694; US-OWN-07 12.722 / 12.504; US-OWN-20 2.413 / 2.423.
All exited 0, with empty stderr; actual output was promoted byte-for-byte.
The failed setup capture (numeric fill_area=1 instead of boolean true) is
retained outside Git and excluded. The owned Paper/bridge were stopped.

## Conflict-only integration with main 0dc628f6

On executable merge tree `442f7738`, all six fresh serial public CLI executions
passed with empty stderr and unchanged 808-file manifests. Wall seconds
(minor / adult): US-OWN-05 166.791 / 160.866; US-OWN-07 12.651 / 12.691;
US-OWN-20 2.318 / 2.323. Actual output was promoted byte-for-byte. Both prior
main and PR captures remain historical tests at their original source identities.
Client regressions plus send-site census passed 647/647; block-truth passed 8/8.

## Conflict-only integration with main 58880afc

On merge tree `30abec81`, six genuine serial public CLI executions passed
with empty stderr and unchanged 815-file manifests. Wall seconds (minor / adult):
US-OWN-05 166.747 / 162.991; US-OWN-07 12.473 / 12.239;
US-OWN-20 2.305 / 2.095. The freshly built adapter ran on owned disposable
Paper 26.4 / ViaProxy 3.5.0 with fill-area enabled, no live model.
Actual output was promoted byte-for-byte. Main's previous canonical capture
is retained as `d1b-main-58880afc-product-stories.jsonl` with historical checks.
An initial fill-area-disabled setup attempt is excluded from qualification.
Client tests passed 594/594 serially; census tests passed separately. The
parallel client+census run hit two cleanup-budget timing failures; both passed
in the isolated guard suite and the complete serial client run.

This is disposable reference Paper evidence for these three product stories,
not physical client-adapter qualification, full product readiness, or launch proof.

## Conflict integration with main 8673f596 (#539)

Merging main `cb8008966` into this branch conflicted in the D1b evidence, so the
current-source capture was repeated. Six serial public CLI executions of
`d1b-pr511-capture.mjs` ran on a freshly built adapter, Java 25, and disposable
Paper 26.4 behind ViaProxy 3.5.0 on loopback 28665/28666/28675/28680 with
fill-area enabled; no live model. All six exited 0 with empty stderr, and the
827-file manifest was unchanged before and after each. Wall seconds (minor /
adult): US-OWN-05 166.976 / 164.912; US-OWN-07 13.447 / 12.365; US-OWN-20
2.591 / 2.238. Rows were promoted unchanged to `d1b-product-stories.jsonl`; main's
prior capture is retained from git as historical `8673f596`. A first attempt that
pointed the driver at Paper instead of the ViaProxy port failed on protocol
version, and its output was discarded, not qualification evidence.

## Conflict integration with main 51c5d6d1

Resolved only integration conflicts, retaining main's protocol additions and
regenerating declarations/census identities. Repeated the six serial public CLI
executions against a freshly built disposable Paper adapter on isolated loopback
28665/28666/28675/28680 (Java 25, ViaProxy, fill-area enabled; no live models).
All six exited 0 with empty stderr and unchanged 827-file source manifests:
US-OWN-05 minor/adult 164.744/163.835 s; US-OWN-07 12.380/12.181 s;
US-OWN-20 2.166/2.131 s. Promoted fresh rows unchanged. Initial setup attempts
failed for missing yaml/ajv dependencies, not product qualification; failed rows
are retained outside the source tree. Client block-truth 8/8, current-source D1b
1/1, and send-site census 54/54 pass. Full historical D1b verification locally
cannot resolve old unmerged commit objects even after fetching main history;
CI remains authoritative for that historical-object check. This capture is not
client-native physical qualification or live-model evidence.

## Integration with main #899 (01a248ccb) requalification

Merging main `01a248ccb`/`4b0068e0` (mesh-port fixture fix #899 changed
`evals/stories/product-gol01-fixture.mjs`; main's own capture was taken at
`01a248ccb`) into PR #511 conflicted in `d1b-product-stories.jsonl` and the D1b
test table. Both sides' captures stay byte-for-byte in Git
(`c4ca5dab0:` and `01a248ccb:docs/evidence/reply-filter/d1b-product-stories.jsonl`)
and are registered as historical sources in `d1b-product-evidence.test.mjs`.
Six fresh serial executions of the unchanged public commands via
`d1b-pr511-capture.mjs` on the merged tree (adapter rebuilt, Java 25, disposable
Paper 26.4 / ViaProxy 3.5.0, loopback 28665/28666/28675/28680, fill-area enabled,
no live model) exited 0 with empty stderr and an unchanged 827-file manifest
before/after each. Wall seconds (minor / adult): US-OWN-05 162.878 / 164.720;
US-OWN-07 13.084 / 13.264; US-OWN-20 2.946 / 3.432. A first attempt failed
immediately (RCON_PORT unset, ECONNREFUSED 25675) and is excluded from
qualification evidence.

## Conflict-only integration with main #1068 (5b616704)

Both prior captures remain at original Git/source identities (`1bb25e13` and
`5b616704`). Six genuine serial public CLI executions on the combined tree
passed with empty stderr and unchanged 827-file manifests. Wall seconds
(minor / adult): US-OWN-05 161.732 / 161.895; US-OWN-07 12.655 / 12.578;
US-OWN-20 2.246 / 2.251. A freshly built adapter ran on disposable Paper 26.4 /
ViaProxy 3.5.0, Java 25, isolated loopback ports 28665/28666/28675/28680,
fill-area enabled, no live model. Fresh rows were promoted byte-for-byte.
Client regressions passed 602/602; send-site census passed 54/54.
This reference-server evidence is not physical client qualification.

## Conflict-only integration with main #594 (a46d9ac49)

Both prior captures remain at their original Git/source identities (`fec713698`
and `a46d9ac49`). Six genuine serial public CLI executions of
`d1b-pr511-capture.mjs` on the combined tree (adapter rebuilt, Java 25,
disposable Paper 26.4 / ViaProxy 3.5.0, isolated loopback
28665/28666/28675/28680, fill-area enabled, no live model) exited 0 with empty
stderr and unchanged 829-file manifests before/after each. Wall seconds
(minor / adult): US-OWN-05 166.150 / 160.617; US-OWN-07 12.507 / 13.131;
US-OWN-20 2.320 / 2.189. Fresh rows were promoted byte-for-byte. This
reference-server evidence is not physical client qualification.
## Conflict-only integration with main caf20ab9 (#991/#1138)

Resolved only the integration hunks: main's workflow/SDK preparation plus the
client-adapter offline test, and the reviewed frozen-corpus mc.vein_mine
exclusion census signature. Both original captures retain exact source identity
(PR head `4b743117`; main's capture from `b09fd36a` at source `8c264340`,
not the later squash tree with the authority sources).
Six genuine serial public CLI executions on the combined tree (fresh adapter,
Java 25, disposable Paper 26.4 / ViaProxy 3.5.0 on isolated loopback
28665/28666/28675/28680, fill-area enabled, no live models) exited 0 with empty
stderr and unchanged 835-file manifests. Wall seconds (minor / adult):
US-OWN-05 166.889 / 163.906; US-OWN-07 12.732 / 12.680;
US-OWN-20 2.369 / 2.525. Rows promoted byte-for-byte. Paper/bridge stopped.
This reference-server evidence is not physical client qualification.
