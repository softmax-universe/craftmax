# D1b current-source requalification

Six actual serial public CLI invocations on the PR414 assembled tree based on main edd346f5, using the freshly built Paper 26.4 adapter, completed with exit 0 and empty stderr. Each invocation snapshots all 790 reviewed source paths before and after execution; the capture script refuses source changes or overwriting an existing capture.

Command: `node docs/evidence/reply-filter/d1b-edd346f5-capture.mjs` with exports from the owned disposable `demo/server.sh env`. Fixture configuration: loopback, claim radius 16, two-helper cap, `CRAFTMAX_FILL_AREA=true`, Java25 with `ActiveProcessorCount=2`. No story deadline, assertion or product policy changed.

Actual elapsed seconds:

- US-OWN-05 minor: 162.442; adult: 163.277.
- US-OWN-07 minor: 12.629; adult: 12.333.
- US-OWN-20 minor: 2.267; adult: 2.287.

The first attempt lacked the required advertised fill_area capability and refused OWN05. That failed capture was retained in the worker workspace outside Git and was not promoted as qualification. The corrected six-run capture is retained in `d1b-edd346f5-fresh-product-stories.jsonl` and promoted byte-for-byte to `d1b-product-stories.jsonl`. Previous canonical bytes remain in `d1b-before-area-batching-product-stories.jsonl`, checked against their original 416f6c67 source identity.

A later rebase onto 5c836f5e changed no reviewed source path. Targeted exact-source test passes; historical test and independent fix-only review remain required. Both owned Paper and owner bridge were stopped after capture.
