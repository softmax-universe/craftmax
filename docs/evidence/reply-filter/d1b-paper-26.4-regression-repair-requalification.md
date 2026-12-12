# D1b requalification for the Paper 26.4 regression repair

Required invariant: canonical D1b rows qualify the actual current product source; no assertion or threshold is relaxed.

The repair changes adapter sources (HelperBodies/StartupHold startup chunk custody, ContainerWorld live-tile comparison, InteractionAuthority/InteractionPhysics level handle). The previous canonical rows are retained byte-for-byte as `d1b-main-8ea30e6a-product-stories.jsonl` and validated against that Git object.

The initial six public CLI executions at `5d5b7928` are retained byte-for-byte as `d1b-pr370-5d5b7928-product-stories.jsonl`, validated against that Git object.

After the delayed entity-adoption repair, six fresh public CLI executions (US-OWN-05/07/20, minor and adult) ran serially against an owned disposable Paper 26.4 fixture (fill_area enabled, claim radius 8) via `d1b-pr263-capture.mjs`. All exited 0 with empty stderr, passed `checkStoryExecution`, and the 733-path source manifest was verified unchanged before and after each child. Elapsed seconds: 183.659, 160.058, 13.003, 13.351, 2.780, 3.311. These outputs are retained byte-for-byte as `d1b-pr370-c5069927-product-stories.jsonl`, validated against `c5069927`.

Main integration at `8ec43d46` changes the adapter's away-work default lookup. Six new actual public CLI executions against the rebuilt owned fixture passed the same checks with the unchanged 733-path manifest: 166.684, 163.737, 13.826, 12.185, 2.165, 2.126 seconds. Those actual outputs replace the canonical rows; no hash-only refresh was used.

Integration with main `124fcc99` (area/build layer-snake traversal, #196) changes watched driver/minds/adapter sources. The previous canonical rows are retained as `d1b-pr370-bfbbf2e6-product-stories.jsonl`, and main's own canonical rows as `d1b-main-124fcc99-product-stories.jsonl`; both are validated against their Git objects. Six new actual public CLI executions (owned disposable Paper 26.4, fill/clear/blueprint enabled, rebuilt jar, unchanged 733-path manifest, empty stderr, `checkStoryExecution` passed) took 166.294, 164.511, 13.423, 13.184, 2.986, 2.558 seconds and replace the canonical rows; no hash-only refresh was used.

Integration of the general entity movement PR (#399) with main `27acdd46` (#396). Main's canonical rows are retained as `d1b-main-27acdd46-product-stories.jsonl` and this PR's previous canonical rows as `d1b-pr399-48a19d1d-product-stories.jsonl`; both are validated against their Git objects. Six new actual public CLI executions (owned disposable Paper 26.4, fill/clear/blueprint enabled, rebuilt jar, unchanged 735-path manifest, empty stderr, `checkStoryExecution` passed) took 166.035, 163.844, 12.432, 12.331, 2.168, 2.543 seconds and replace the canonical rows; no hash-only refresh was used.
