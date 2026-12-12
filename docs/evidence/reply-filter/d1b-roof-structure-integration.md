# Structure/roof integration D1b requalification

Required invariant: retain real six public Paper CLI executions with their full exact-source manifest, and retain historical captures without relabeling. No hash-only refresh or acceptance waiver.

Integrated current main 114fe6a2 into the existing PR308 branch. The conflict resolution keeps both structure discovery guidance and autonomous work-continuation guidance in hello and mc_query, plus continuation on clear actuators. Only the assembled aide2 census identities changed. Both previous canonical evidence files are preserved byte-for-byte as d1b-bca96132-product-stories.jsonl and d1b-main-ebae85d-product-stories.jsonl, validated against original Git source identities.

Executed these actual public CLIs serially on an owned disposable Paper 1.21.8 server at ports 29665/29675/29680 with fill_area enabled, without a live model/provider:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr, between 2026-12-11T13:42:12Z and 13:48:26Z. Canonical d1b-product-stories.jsonl retains actual stdout, timestamps, class, command and the complete 713-path SHA256 manifest. Server stopped after capture.

Fresh focused Node guidance/census: 58/58. Full Paper JUnit: 1042/1042. Fabric RoofClearTest: 4/4 on Java25. Native-mock Fabric regression is not a new live Fabric qualification claim. Hosted exact-head CI and independent exact-head review remain landing requirements.
