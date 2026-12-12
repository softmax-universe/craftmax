# PR263 integrated shape-fanout requalification

Required invariant: all six public story commands execute on the reviewed source and preserve their actual results and full source manifest. No hash-only refresh or relaxed acceptance.

The f1ba4bb3 CI failures included duplicate historical evidence rows (same 04d07d79 file), a mislabeled 70b1a00d history row whose bytes actually match baf02abd, and a stale current capture inherited from main. Main434db478 repaired owner-teardown evidence; it is now integrated. The duplicate row was removed, and the mislabeled duplicate file was removed: its exact bytes remain as d1b-baf02abd-product-stories.jsonl, checked against baf02abd. Main434db478's actual six-command capture is retained byte-for-byte in d1b-main-434db478-product-stories.jsonl and checked against its original source.

Fresh public executions on source f83d2dcd used the tracked d1b-pr263-capture.mjs with Node24.12.0 and a disposable survival Paper fixture on loopback29865/29875/29880, fill_area enabled. All six exited0, stderr empty, checkStoryExecution passed. Each manifest contained731 files and was compared before and after each execution.

US-OWN-05 minor:163.833s; adult:163.945s.
US-OWN-07 minor:12.228s; adult:12.110s.
US-OWN-20 minor:2.061s; adult:2.930s.

These actual rows were promoted to d1b-product-stories.jsonl. Full local Java adapter suite passed1095 tests with zero failures; no tracked executable source changed after capture. Worker notes restored to main's3998 estimated tokens, removing only two redundant PR-added guidance links.
