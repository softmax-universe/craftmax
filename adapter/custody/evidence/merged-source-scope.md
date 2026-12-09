# Merged-source recapture and verification

The source integration at `81217de4c86f30cefa671e86731af328b022fc63` includes
main `f06ada6`, including creative/owner-optional behavior. The native artifact
`native-merged-creative-paper.json` was recovered from the interrupted working
session; its original source hashes identify its actual inputs, not its filename.

Independent verification recomputed all 108 captured source SHA256 values against
this integrated tree: zero mismatches. There are 196 observations and six no-event
operations, including BOTH ProtectionFixture identical replacements. It explicitly
reports `productionGrants=false` and `cleanupVerified=true`. The original Paper and
RCON ports 34285/47441 were independently checked closed. The runner's cleanup
check covers its third transport port; no separate third-port check is claimed.

A full forced Java rerun initially failed eleven custody class initializations
because the continuation workspace lacked its three pinned input jars. Those were
recovered from the exact owned disposable Paper state and checked against the
previously pinned Paper, concurrentutil and fastutil SHA256 values. The complete
command was rerun, not merely the eleven failed classes:

    adapter/gradlew -p adapter --no-daemon --max-workers=2 \
      :test :custody:test check jar --rerun-tasks

The rerun exited zero. Programmatically aggregated JUnit XML totals: adapter 664,
custody 380; both zero failures, errors and skips. Java 21 and the three explicit
CUSTODY_*_JAR inputs were supplied. All thirteen maintained TEST reporter/pre-entry
controls passed. Ten native historical source-hash provenance tests also passed;
this does not clear GitGuardian or establish a private detector substring.

The native and modeled tests remain PARTIAL coverage, not production admission.
No production code or captured Java/fixture/launcher source was changed during
this recovery. The next acceptance target and exact unresolved producer gaps are
in `production-readiness.md`. No production grant, final cold approval, green
required CI, main merge, live deployment or dependent-card release is claimed.
