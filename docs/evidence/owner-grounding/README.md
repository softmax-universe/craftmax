# Owner command grounding evidence

Required invariant: every command is grounded against adapter-origin command-time context, never browser pose or a later cached state; only the owning helper receives gaze. Safety, claim, capability and text gates remain unchanged.

`paper-recorded.tap.gz` is a real owned Paper capture through Connector, AIDE bridge and loopback AIDE relay. Eight scenarios exercise both in-game and Command Deck input: exact oak-log dig, come within radius from a displaced start, two-cell dirt pillar on a looked-at up face, and a no-target question without an action. Receipts are real adapter receipts and mutations/arrival are independently checked by Mineflayer and RCON. The model-port decisions are explicitly authored recordings keyed by purpose, projected semantic command facts, guidance and output schema. No live inference or live-model accuracy is claimed. The projection excludes time, camera angles and distance; transport tests separately assert the full snapshot is preserved unchanged.

This is not native v4/Speaker inference qualification and does not establish that Minecraft text moderation displayed the authored decision wording. Conversation decision replies and physical actions are verified; existing speech gates may suppress or rewrite a reply. Do not treat decision text as a shown receipt.

Suggested reproduction on a fresh owned fixture:

    CRAFTMAX_FILL_AREA=true demo/server.sh up
    eval "$(demo/server.sh env)"
    node --test connector/paper/owner-grounding.test.mjs
    demo/server.sh down

Hosted execution is in the `paper-conformance-shard` interaction/ws lane (main, schedule or manual full-suite dispatch), not PR core-wire smoke. Only that lane enables optional fill and installs connector dependencies.

Offline regression:

    node --test connector/test/aide2.test.mjs
    node --test examples/aide-command-deck/test/*.test.mjs

Author recordings only explicitly with `node connector/test/author-owner-grounding.mjs`; tests never regenerate them. These goldens qualify deterministic routing/context/action regressions, not future model behavior.
