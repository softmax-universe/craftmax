# D1b requalification on PR86 merged with main 90a1e648 (Paper 26.4)

Six fresh public CLI executions (US-OWN-05/07/20, minor and adult) via
`d1b-pr86-merged-capture.mjs` against an owned disposable Paper 26.4 build 53
fixture (ViaProxy owner bridge), fill_area=true, helper cap 2. All exited 0 with
empty stderr and passed `checkStoryExecution`; source manifest unchanged before
and after each run. Canonical `d1b-product-stories.jsonl` is this capture. The
prior PR86 capture (source 249c4811, Paper 1.21.8) is retained as
`d1b-pr86-249c4811-product-stories.jsonl`; main's 90a1e648 canonical rows as
`d1b-main-90a1e648-product-stories.jsonl`. An earlier attempt failed in 0.2s
because minds/ npm dependencies were not installed (no story ran); not retained
as evidence. No live inference, recording or provider change.
