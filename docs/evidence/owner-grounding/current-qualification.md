# Current grounding qualification

Required invariant: recorded decisions must be joined to authenticated command-time pose, actual owner chat, adapter evidence.shown, receipt-backed Deck projection and authoritative world effects. Prior-source goldens do not qualify current product stories.

At source `51e1ee89`, the isolated loopback Paper 1.21.8 fixture passed all eight game/Deck cases (break-that, come-here, face-adjacent pillar, no-target ask). `current-shown-paper.log.gz` retains the actual TAP and eight answer rows with raw snapshots, shown wording and action receipts. No live model was called and no recordings were regenerated.

The same source also passed all six public D1b CLI invocations: US-OWN-05/07/20, minor and adult. Each had exit 0, empty stderr, passed checkStoryExecution and retained the identical full 682-file manifest before and after execution. The current canonical `docs/evidence/reply-filter/d1b-product-stories.jsonl` contains those real outputs. Elapsed milliseconds in OWN05 minor/adult, OWN07 minor/adult, OWN20 minor/adult order: 173020, 166465, 16448, 16536, 4826, 4686. All throughput, conservation, exact-cell and shown-reply gates remained unchanged.

The deployed plugin matched the built native artifact SHA256 `dc5c9143fac92abd221077f71693bc27f0463246d425f23cd82aabfd39d71a13`; adapter/spec/driver source is identical to the qualified owner-pose slice. The later parent integration adds only evidence/documents, not any bytes in the measured manifest. Earlier captures and failed attempts remain in Git; none were relabelled as this run.

Local assembled checks: Connector 386 pass/11 skip, Deck 86 pass/1 skip, text provenance 14/14 and doctor 149 checks pass. These counts do not substitute for required exact-head hosted CI or independent review. The physical capture proves recorded regression behavior, not live-model accuracy or browser visual acceptance.
