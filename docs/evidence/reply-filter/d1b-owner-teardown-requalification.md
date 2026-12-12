# D1b qualification after the owner teardown repair

Required invariant: the canonical six D1b executions must run against the actual
reviewed product source. Historical results must retain their original identities;
changing a recorded source hash is not qualification.

The owner teardown repair in PR #347 changed `driver/src/owner.mjs`. The main push
run 48902316800 passed driver-unit but failed evals-unit because the existing
D1b manifest still contained the pre-repair owner digest. The named exact-source
D1b test reproduced that mismatch locally. No product or assertion change is
needed for this follow-up.

The previous canonical capture is retained byte-for-byte as
`d1b-baf02abd-product-stories.jsonl` and validated against the original full source
manifest at `baf02abd`. The existing current-source test and all thresholds remain
unchanged.

Qualification on source `70b1a00d`: built the adapter/protection jars and ran a
fresh loopback Paper 1.21.8 fixture with optional fill enabled on ports
31665/31675/31680. Executed OWN05, OWN07 and OWN20 serially under both minor and
adult classes using the ordinary `node evals/stories/run.mjs --id ID --data-class
CLASS` commands. All six exited 0 with empty stderr, passing the unchanged wire,
owner and server assertions. No live model/provider was selected.

The replacement canonical capture retains actual stdout and the complete
714-path source manifest. Source bytes were checked again after all executions.
OWN05 required/optional throughput was 145.09/224.10 blocks/min for minor and
144.81/224.17 for adult at 150 ms added RTT, above the unchanged 120/150
thresholds. Both OWN07 executions gave three logs with matching receipts;
both OWN20 executions gave sixteen cobblestone with matching receipts. All four
transfer runs reported zero model calls and zero violations. The owned fixture
was stopped after capture.
