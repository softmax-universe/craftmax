# D1b instant-receipt integration requalification

Six actual serial public CLI executions on the PR429 tree based on 315d0a13, with a freshly built Paper 26.4 adapter, exited 0 with empty stderr. All 790 reviewed source files stayed unchanged before and after each execution. The preserved prior canonical executions match 905f510e and remain in `d1b-before-pip-latency-product-stories.jsonl`; their hashes and outputs were not relabeled.

Command: `node docs/evidence/reply-filter/d1b-pip-latency-capture.mjs`, with `demo/server.sh env` exports. Disposable local Paper: claim radius 16, maximum helpers 2, fill-area enabled. No live LLM.

Measured wall seconds, minor/adult respectively:

- US-OWN-05: 166.773 / 167.068
- US-OWN-07: 12.645 / 12.433
- US-OWN-20: 2.335 / 2.313

The capture reports six invocations and zero validation failures. Full raw outputs and source identities are retained in `d1b-product-stories.jsonl`. Server shutdown follows capture; these timings are qualification evidence, not user-facing ack-latency measurements.
