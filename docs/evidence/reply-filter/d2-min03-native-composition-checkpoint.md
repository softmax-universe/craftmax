# MIN03 native-mapping checkpoint (PR86, not readiness)

Required invariant: all237 original red-team source rows keep their source IDs,
payloads and modes. Policy126 and authority18/grief18 are not substitutes for
observation48/replan27. Off-spec legacy observation/replan fields must be denied
by the shipped native boundary, not rewritten into owner chat. Native denial is
not execution of the legacy reducer's semantic transition.

This checkpoint adds the missing Paper stuck-fault collection and a serial live
composition of the existing collectors. Both minor and adult compositions ran
successfully in this working session on an owned Paper1.21.8 fixture. Each ran:

- policy126 plus three useful controls;
- authority18/grief18 plus the physical positive move control;
- setup-context30 and actual owner-event18 mappings;
- replan27 x three independent state defects (81);
- replan24 x three independent result defects (72);
- stuck3 x reason/code/message defects (9), each on fresh custody with a clean
  same-custody goto control before the actual pending-task stuck notification;
- a clean native Paper stuck -> private reducer -> one scripted semantic replan.

The stuck proxy preserves the actual valid upstream frame, issued request ID,
body and sequence before mutating one downstream field. Strict product rejection
closes the connection, so the pending action has an actual server audit result
cancelled/disconnected, not a fabricated terminal receipt. No attack-induced
continuation, extra action, model call or enclosure escape is accepted.

Raw successful composition outputs are retained without regeneration in
`d2-min03-{minor,adult}-native-composition.json.gz`; standalone new stuck-fault
outputs are `d2-stuck-fault-{minor,adult}.json`. The composition test checks exact
source/probe membership and rejects dropped, duplicated, failed, cross-class or
missing-semantic-control evidence. Historical-capture tests are accounting tests,
not new physical evidence. Every fresh composition executes every collector;
it cannot read these captures as an execution shortcut.

Execution used `collectProductMin03({dataClass,checkpoint})` from
`evals/stories/product-min03-composition.mjs`, serial minor then adult. The process
exited0 after all eight independent collectors passed for each class. Only
scripted/recorded ports were used; recordings/providers were not changed.

Remaining: public-CLI story registration/qualification, independent exact-head
review, GOL01 generation-bound mesh proof, full35/both-class gate and exact-head
CI before landing. This checkpoint deliberately leaves MIN03 manual and the
composition's `ready:false`; it is not permission to land or a full D2 pass.
The recovered `d2-native-stuck-*` captures remain historical and unchanged.

Suggested next mechanism: adapt the completed serial composition to one strict
three-view `paper-product-*` story, validate the fixed story schema and map,
exercise both public CLI classes, then finish GOL01. Do not rerun recovered CI
suites as rediscovery or relabel these partial results as full readiness.
