# Current owner-pose D1b qualification

Required invariant: all six public story CLI invocations must succeed on the complete current source manifest; historical expected hashes and throughput thresholds are not refreshed.

The source at `0cec0167` (native implementation unchanged from `722cb9c3`) passed US-OWN-05, US-OWN-07 and US-OWN-20 for both minor and adult on a fresh isolated loopback Paper 1.21.8 fixture. Every real output passed `checkStoryExecution`, with empty stderr, exit 0, and the same 682-file SHA256 manifest before and after execution. These actual outputs replace the canonical `d1b-product-stories.jsonl`; the prior 667-file capture remains unchanged in Git at `722cb9c3:docs/evidence/reply-filter/d1b-product-stories.jsonl` and does not qualify later source.

Elapsed milliseconds in OWN05 minor/adult, OWN07 minor/adult, OWN20 minor/adult order: 168972, 166820, 14806, 13476, 3355, 3160. Roof gates, exact cells, conservation, shown replies and independent owner/server checks were unchanged. The earlier unsuccessful roof attempt remains retained in `owner-pose-roof-failure.jsonl.gz`.

The deployed plugin matched the built artifact SHA256 `dc5c9143fac92abd221077f71693bc27f0463246d425f23cd82aabfd39d71a13`. No live model was called. This is native adapter/product-story qualification, not a live-model accuracy or later connector-grounding claim.
