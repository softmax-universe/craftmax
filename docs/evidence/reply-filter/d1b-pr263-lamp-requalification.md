# PR263 lamp repair: exact-source requalification

Required invariant: retain real successful public CLI commands against the unchanged executable source, including full stdout/stderr, original status and full manifest. Never relabel historical output by refreshing hashes.

The self-sourced lamp shape-filter repair at 6e93ea86 changed adapter source after the previous D1b capture. The previous canonical six rows remain byte-identical as `d1b-pr263-567b5bab-product-stories.jsonl`, checked against that historical Git identity. The canonical `d1b-product-stories.jsonl` now contains six new actual executions, not edited prior output.

On 2026-12-11, the checked-in `d1b-pr263-capture.mjs` ran serially with Node 24.12.0 against a rebuilt owned disposable Paper 1.21.8 build60, loopback ports 30865/30875/30880, survival helper, fill_area enabled. All six commands exited 0 with empty stderr, passed `checkStoryExecution`, and retained the same complete 731-file source manifest before and after every invocation:

    US-OWN-05 minor: 164.066 seconds
    US-OWN-05 adult: 168.065 seconds
    US-OWN-07 minor: 13.137 seconds
    US-OWN-07 adult: 12.089 seconds
    US-OWN-20 minor: 2.005 seconds
    US-OWN-20 adult: 2.542 seconds

Integration of main 72f69141 during capture changed only workflow/readiness documentation, gitignore and regression-gate tests, none within the executable manifest. The capture's unchanged-source assertions passed across that integration. No acceptance, classifier, source-manifest scope or physics guard was weakened.

An earlier attempt lacked the minds package dependencies and failed immediately on all six invocations; it was not promoted. Dependencies were installed before the complete successful recapture. This is scripted native Paper evidence, not live-model accuracy.
