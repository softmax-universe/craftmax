# D1b source-custody repair after creative placement integration

## Required invariant

Retain actual public CLI executions of US-OWN-05/07/20 under both authenticated
classes against the complete current executable source manifest. Historical output
must retain its original source identity; changing its hashes is not qualification.
The existing exact-source assertion remains intact.

## Source audit and reproduced failure

At main `5215f534b9b81e82d6c4d59ad49dcc4601ce58ef`, the evidence test reproduced
the reported BlockWorld.java mismatch (recorded SHA256 `3ed0725db0f1619ffd4a3dc3c920e3b39f676463a902af33d2dd2e80cae407a4`,
current `dcd9aa35c7b00d4eeae971fcbc8eed04357a26ac6c7009e5b06bf193eeadf4fb`).
All four mismatched manifest paths originate in PR115, commit
`dd9b8551e25810e2be7336cf5bf69573a99e2e13`:

- `BlockWorld.java`: creative placements now use oriented BlockData both during
  the protection callback and final write (directional facing, log axis, slab half).
  This is behavior-affecting, not formatting. Survival placement keeps setType.
- `HelperBodies.java`: advertises the optional creative capability when enabled.
- `spec/v0.1/events/body.appeared.json`: permits that optional capability.
- `driver/src/protocol.d.ts`: regenerated matching event types.

The D1b fixture does not enable creative mode, but source custody still requires
fresh execution rather than asserting that the changed branch is irrelevant.
The prior six rows are preserved byte-for-byte in
`d1b-main-56515e1-product-stories.jsonl`, SHA256
`233acc82037d20888c97541e37f9e626442525ac347af392e25f5c149d4ee10c`.
An added historical test verifies every recorded source hash against original
commit `56515e148631ce8616c5ed05b1bdebe98150a1b0` and rechecks the saved results.

## Suggested mechanism

Build the adapter and separate protection fixture with Java21, start a fresh
owned loopback Paper1.21.8 using `CRAFTMAX_FILL_AREA=true` and ports
33665/33675/33680, then execute serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Capture each real subprocess's stdout, stderr, exit status, error and full source
manifest, and verify source bytes are unchanged after every process. No live
model/provider, creative mode, physical assertion changes, deadline changes,
rate-floor changes, or evidence-only hash refresh is involved.

## Measured result

All six public commands exited 0 with empty stderr, no subprocess errors, and
one passed story with all three wire/owner/server views and zero failures/skips.
The replacement `d1b-product-stories.jsonl` retains these real outputs and the
complete 633-path manifest, checked unchanged after each process.

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 145.11078044649315 | 194.2285465486632 |
| adult | 144.29652645168585 | 196.54766685408939 |

Both roof modes placed exactly 200 cells at 150 ms added RTT; unchanged floors
remain required >=120 and optional >=150. Inventory conservation, private shown
receipts, protection checks and audit equality were not modified. These are
reference survival-mode product executions, not creative-mode qualification or
production-host/scale evidence. The owned Paper was stopped after capture and
independent socket probes verified all three owned ports closed.
