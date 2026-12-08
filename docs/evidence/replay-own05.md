# US-OWN-05 roof replay qualification — Part of #74

Scope: this bounded leaf adds paired product roof replay, not every-current-story
or world replay. No gates, deadlines, recordings or provider/model choices changed.

## Real execution

Owned disposable Paper 1.21.8, built adapter, loopback ports 31665/31675/31680,
CRAFTMAX_FILL_AREA=true. Both commands ran the actual private AgentSession/RoofHost,
with the mandatory product text gate and unchanged wire/owner/server assertions:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor --replay-tape NEW_PRIVATE_PATH
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult --replay-tape ANOTHER_PRIVATE_PATH

Both exited 0, all three views passed, empty stderr. Each private tape contains
740 actual normalized inputs and 368 emitted actions across required then optional
hosts: 259 required actions + 109 optional actions, including both real shown
completion receipts and both closes. Counts are measured, not invented targets.
No model calls occur.

| Class | Required wall ms / blocks per min | Optional wall ms / blocks per min |
| --- | --- | --- |
| minor | 86368.683275 / 138.9392491001826 | 61118.7193 / 196.33919259823236 |
| adult | 85120.433203 / 140.97672613321558 | 61033.401644 / 196.61365214402534 |

Each mode placed exactly 200 distinct cells. Capture I/O is inside measurement;
the approved floors remain required >=120 and optional >=150 at 150ms added RTT.
Independent world, source/container/hand, drops, private owner display and exact
wire/audit receipt checks passed unchanged.

Paper was stopped and independent socket connects confirmed all three owned ports
closed. Each EXACT saved shell-quoted command ran from `/` under the absolute
`minds/test-support/no-network.cjs` preload. Both exited 0, empty stderr:

    {"status":"passed","steps":740}

Tapes stayed exclusive 0600 in a 0700 owned directory outside the checkout and
artifacts. Neither tapes nor private values are published.

## Current-source normal story requalification

After integrating main 2143a71, six fresh real public CLI processes ran serially:
US-OWN-05/07/20, each minor and adult. Every process exited 0 with empty stderr;
all three views passed. Their original command/stdout and freshly collected
complete source manifests are retained in
`reply-filter/d1b-product-stories.jsonl`. No old result was merely rehashed.
Historical records remain in Git. This is source-custody requalification, not
replay support for US-OWN-07/20, which remain explicitly unsupported.

## Advancing-main integration requalification

After integrating main `97c8a3c` in `0c33785`, all six normal public
OWN05/07/20 commands ran freshly again, serially, for both classes. Each exited
0 with empty stderr and all three views passing. The current JSONL contains
these authentic results and complete 632-path source manifests; earlier records
remain unchanged in Git at `cf14b3b`. This resolves the hosted merge-checkout
source mismatch, not by relabeling old output.

Both roof classes were also freshly captured on owned Paper ports
32665/32675/32680, with the same built adapter, fill-area opt-in, text gate,
150ms RTT and unchanged physical checks. Each actual tape again has 740 inputs
and 368 actions (259 required / 109 optional). Measured capture-inclusive rates:

| Class | Required wall ms / blocks per min | Optional wall ms / blocks per min |
| --- | --- | --- |
| minor | 83561.293533 / 143.60715939923745 | 61047.415935 / 196.56851672111645 |
| adult | 83617.998959 / 143.50977241017094 | 62078.323086 / 193.304190633111 |

After stopping the owned Paper PID, independent socket probes required
ECONNREFUSED on all three ports. Both exact saved commands then ran from `/`
under the absolute no-network preload and returned `passed`, 740 steps,
exit 0 and empty stderr. The exclusive 0600 tapes remain in a private 0700
local directory outside the checkout/artifacts; no private values are published.
These results still make no replay claim for OWN07/20 or world restoration.

## Failed diagnostic retained separately

The first minor capture failed the unchanged required rate floor:
110.31831946959367 blocks/min <120. It remains a failed 520-input diagnostic,
not successful acceptance. Repeated cloning/hashing of redundant accumulated
reporting receipt history was removed from decision checkpoints. Every complete
receipt remains an ordered tape input; changed-cell decision memory and outputs
still compare in full. Both classes were then freshly captured on that code;
the successful measured results above are not relabeled failed output.

Required invariant: pre-effect fsync and full actual decision parity, continuous
paired host checkpoints, custody/text gates, immutable original physical criteria.
Suggested mechanism: the commands and private-file procedure in
`evals/replay/README.md`. A matching prefix is diagnostic, never a new physical
execution or final-world restoration claim.
