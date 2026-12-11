# PR268 final integration requalification

Required invariant: six real public CLI executions with stable complete current-source manifests; never relabel old hashes or waive physical CI.

GitHub's PR test merge included main's HelperBubbles change after the preceding evidence capture. Evals CI job149635383944 failed the exact-source assertion at evals/test/d1b-product-evidence.test.mjs:162. Integrated main at source0507cdf004d1ae0875945fa8a43fd4609c906237, built fresh adapter and protection jars with Java21/Gradle (BUILD SUCCESSFUL), and ran all six ordinary product-story CLIs on an owned loopback Paper1.21.8 build60 fixture with CRAFTMAX_FILL_AREA=true.

All six US-OWN-05/07/20 x minor/adult invocations exited0 with empty stderr, passed checkStoryExecution, and retained identical complete709-file SHA256 manifests before/after each run. Serial elapsed milliseconds:165417,164123,12688,12290,2272,2319. Original stdout/stderr/exit records replace the canonical JSONL only after all six validate. Prior records remain in Git at0507cdf. The fixture was stopped. The first attempt failed before story execution because evals dependencies lacked yaml; its real failure was retained locally, locked evals dependencies installed, then all six rerun.

Focused synthesis/verification/store, missing-primitive Factory/Face and retry-bound tests:32/32 in1540.102093ms. Doctor with probes/quiz:153PASS after installing locked evals dependencies. Census test exceeded60s and is not a pass. Independent incremental integration cold review approved0507cdf; exact final evidence review and genuine required CI/physical acceptance remain separate and mandatory. No product source, census snapshot, thresholds or policy is weakened by this recapture.
