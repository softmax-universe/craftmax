# Authored owner-team port fixtures

These three JSON replies are deterministic authored test fixtures, not sampled
model outputs or evidence of model quality. No provider/model has been chosen.
They bind the exact public `owner-team` purpose, prompt and strict schema:

- one request with both checked `dig`/`basement` and `wall`/`build` slots;
- one independent dig-only request;
- one independent wall-only request.

The actual recorded backend validates each request against its SHA256 filename
and validates its reply without coercion. Changing the instruction/roster/schema
must produce a missing-recording failure, not fabricate a matching success or
regenerate inherited recordings. Session/body IDs and typed world parameters are
not part of this prompt or model response. The physical comparison uses these
same three immutable fixtures on every scene and counts actual backend calls.
