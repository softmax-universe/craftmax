# Trusted server-event grading

`gradeRevisions(events)` returns one stone-trial grade per exact
`{actor, connection, policyRevision}` tuple, in first-seen order. `gradeStoneTrial`
refuses mixed or absent bindings. Read only `type` rows from the operator's
`actions.jsonl`, never client claims, action parameters or inventory snapshots.
World-state checks remain required separately.

Supply `policyRevision` (1–128 ASCII letters/digits/`._:-`) in the authenticated
hello, e.g. `connector.connect({policyRevision: 'policy-sha'})`. It is a policy
label, not a credential. A policy swap opens a new connection and hello; repeated
hello cannot relabel a connection. Legacy hello still works but produces no
gradeable events. Revisions do not share table placement or pickup credit.

Reference Paper events are recorded only after successful helper mutation:
`place` includes block and world-qualified position; `craft` includes item,
count, workstation position and server-checked `ownTable`; `pickup` includes
item/count/source. The actor is the helper ID, not the owner used for protection
callbacks. Survival stone breaking records the actual cobblestone inventory
delta as a pickup; creative or non-cobblestone drops cannot score. Loose item
pickups are `unknown`: `/give`, player drops and preexisting entities cannot
be promoted to natural-stone evidence. This is deliberately conservative.

Placed-cell provenance is retained in chunk PDC, including player placements;
replacing a cell cannot turn placed stone into natural stone after restart.
Table ownership is server-memory-only, so restart requires a new table placement.
The grader requires an earlier own placement in the same binding and position,
plus `ownTable: true` from the server; foreign/generated/replaced tables fail.
This is a reference fixture, not a historical world provenance reconstruction:
start a fresh controlled trial world with this plugin installed before players
modify it. World-edit/plugin mutations outside normal events are out of scope.

Run `node --test evals/graders/*.test.mjs` or `npm --prefix evals test` (CI).
These are offline/mock provenance regressions, not real Paper acceptance.
