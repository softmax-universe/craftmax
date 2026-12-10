# Receipt-backed grounding statements

Required invariant: target-specific wording and no-target questions must pass the
normal owner/class/vocabulary/drop/uncertainty gates and Paper moderation. Copying
an authored decision's `reply` string is not display evidence.

The app-owned `mc_grounding` actuator accepts only a command ID and a finite
selection (`block`, `owner`, `adjacent`, `ask`). The host registers that command
from an authenticated owner event or fresh adapter query, stores its immutable
snapshot, and fences route, bridge epoch, body/owner and latest command at final
admission. Cancel invalidates it. Commands expire after two minutes and are
one-use even after pacing/refusal/drop/uncertainty. The model cannot submit a
pose, coordinates, arbitrary wording, policy or provenance grant to this tool.

The host renders a small reviewed vocabulary (generic `block` for other material
IDs), then mints an exact one-use internal grant within Connector's existing text
admission. The frozen template vocabulary checks numeric forms independently;
ordinary model answers retain their unchanged two-line strict answer vocabulary.
Owner class/length/diagnostic, durable dropped/uncertain text, current context,
pacing and adapter moderation all remain active. A target statement is not a
world-success claim. Entity/block ambiguity asks rather than guessing.

The Deck renders this effect only from an adapter `done/shown` receipt and its
actual `evidence.shown`, not from proposed model wording. Its generic authenticated
AIDE transport now lives at `connector/local-relay.mjs`; the example reuses that
transport rather than duplicating authentication/history logic as UI code.

`connector/paper/owner-grounding.test.mjs` checks eight authored recorded cases:
break-that, come-here, face-adjacent pillar and no-target ask, each through game
and Deck ingress. It asserts the actual owner chat, shown receipt, Deck projection
and authoritative physical action/no-action result. `owner-grounding-text.test.mjs`
uses a real Connector and synthetic endpoint to test strict minor/adult gates,
forged options, stale command/cancel/route/owner fences, no-target/ambiguity and
durable moderation drops. Synthetic receipts are not Paper moderation evidence.

Recorded fixtures remain explicitly authored goldens, never live-model accuracy.
They are keyed with purpose/prompt/schema and stable ordering of semantic snapshot
fields; transport preserves the adapter's exact original snapshot. Tests never
regenerate them. No provider/model selection or AIDE harness changes are included.
