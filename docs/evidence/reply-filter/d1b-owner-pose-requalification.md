# Owner-pose native integration: current-source D1b qualification

Required invariant: the six public product-story CLI executions retain their real
stdout, empty stderr, successful exit codes and all current source hashes. No
expected-hash refresh or previous execution relabeling is acceptable.

On the owner-pose source at `16140abd`, a fresh owned loopback Paper 1.21.8 server
with fill_area enabled executed US-OWN-05/07/20 for minor and adult serially. All
six invocations passed `checkStoryExecution`; each retained the same complete
667-file source manifest before and after execution. The current
`d1b-product-stories.jsonl` contains those actual outputs. Its full evidence test
passed 6/6. Previous main recordings remain unchanged in Git at
`16140abd:docs/evidence/reply-filter/d1b-product-stories.jsonl` (before this evidence
commit), not falsely relabelled as new-source results.

Elapsed milliseconds in OWN05 minor/adult, OWN07 minor/adult, OWN20 minor/adult
order: 168971, 173976, 12681, 12179, 2561, 1752. Roof throughput, exact cells,
conservation, shown replies and independent owner/server assertions remained
mandatory; no thresholds were changed.

Preserved failure: the initial attempt on reused scene state failed OWN05/minor
with `Event windowOpen did not fire within timeout of 20000ms` and exited1 after
104865ms. It produced no replacement green evidence. Retrying on a fresh isolated
scene passed; the underlying reused-scene cause has not been established.

Scope: scripted/recorded product story qualification of the native adapter slice,
not live-model accuracy and not qualification of the later grounding slice's
changed reply vocabulary. That slice must retain its own current-source gates.
