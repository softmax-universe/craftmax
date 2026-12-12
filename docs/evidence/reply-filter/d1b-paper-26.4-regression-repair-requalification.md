# D1b requalification for the Paper 26.4 regression repair

Required invariant: canonical D1b rows qualify the actual current product source; no assertion or threshold is relaxed.

The repair changes adapter sources (HelperBodies/StartupHold startup chunk custody, ContainerWorld live-tile comparison, InteractionAuthority/InteractionPhysics level handle). The previous canonical rows are retained byte-for-byte as `d1b-main-8ea30e6a-product-stories.jsonl` and validated against that Git object.

Six fresh public CLI executions (US-OWN-05/07/20, minor and adult) ran serially against an owned disposable Paper 26.4 fixture (fill_area enabled, claim radius 8) via `d1b-pr263-capture.mjs`. All exited 0 with empty stderr, passed `checkStoryExecution`, and the 732-path source manifest was verified unchanged before and after each child. Elapsed seconds: 166.9, 163.0, 12.7, 12.5, 2.2, 2.1. The server was stopped afterwards.
