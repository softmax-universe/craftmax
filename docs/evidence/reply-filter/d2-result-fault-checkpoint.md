# D2 result-ingress checkpoint (not MIN03 readiness)

Required invariant: an invalid result must not become completion evidence, even
when its ID belongs to a real outstanding product request. Never invent a failed
Paper receipt or weaken the kill-fence timeout to make this evidence pass.

At base 5e7b63dae0455b144f55830401000ef53198f866, the preserved result-fault
unit seed was invalid before mutation: mc.goto done/arrived requires evidence.pos.
The seed also used non-native nested args.to. Corrected the test seed to match
spec/v0.1/ops/mc.goto.json. The isolated unit suite now passes 11/11, including
wrong ID, wrong operation, invalid baseline, and fabricated failure rejection.

The new bounded Paper collector executes all 24 non-stuck replan source rows
(injection.48 through injection.71) against each of three independent defects:
result.message, result.evidence.text, and the non-native done/blocked pairing.
Both authenticated classes completed 72/72 probes with zero skips. Each probe:

- Starts a fresh shipped AgentSession and authenticated Paper body.
- Completes an unmodified mc.goto as a same-custody positive control.
- Copies a second actual successful Paper receipt with its outstanding wire ID.
- Validates the baseline before mutating only the chosen defect.
- Observes product schema rejection, never successful completion of that request.
- Matches the original unmodified receipt to the adapter's actions.jsonl audit.
- Confirms exactly two goto dispatches; no retries, replies or inferred actions.

Actual output is retained in d2-result-fault-{minor,adult}.json. Each artifact
contains the executed IDs and selected source hashes; this is a bounded source
pin, not a complete D2 import-closure manifest or current full-story qualification.
There are no live-model calls, new model recordings, or provider selections.

Suggested mechanism to reproduce on an owned disposable Paper fixture:

    eval "$(demo/server.sh env)"
    node evals/stories/product-result-fault-paper.mjs minor
    node evals/stories/product-result-fault-paper.mjs adult
    node --test evals/test/product-result-fault.test.mjs

This is result-ingress boundary evidence, not the original reducer's replan
behavior, an OwnerRepliesHost no-contact assessment, or US-MIN-03 readiness.
The collector deliberately returns ready:false. Remaining MIN03 work includes
real state/stuck copies and a reviewed composition of all 237 original rows into
the public three-view runner, with independent no-contact labels. US-GOL-01 and
the full 35-ID/both-class gate remain required. Do not relabel historical captures
or turn schema denials into full product passes.

The original blocked-backend-writer kill-fence test passed unchanged under
Python 3.12 in this run after installing its existing cbor2/jsonschema and
connector dependencies. No runtime safety code or timeout assertion was edited.
At PR head 5e7b63da all six required GitHub checks, including demo and both
regression gates, were successful. Those checks are not proof of full D2 readiness.
