# OWN07/20 transfer replay qualification

Part of the session-replay work tracked by the original #74 idea; no public
issue closure. This leaf covers only the product transfer hosts.

## Required invariant

Capture the actual ordered SmallJobsHost normalized inputs and complete product
transition outputs before memory commit/effects. Offline replay compares every
action and full memory using `small-jobs-product`; it dispatches no model or
adapter operation. Mandatory product text, claim, capability, material, receipt,
owner-inventory and three-view story assertions remain unchanged. A matching
failed/interrupted prefix is diagnostic, not a passed story or restored world.

## Qualification mechanism and observed results

Built the adapter/protection jars from this source and used an owned disposable
loopback Paper 1.21.8 on ports 30665/30675/30680 with optional fill enabled for the
separate existing D1b roof qualification. No live model/provider was selected.

For each ID and class, ran the real public command:

    node evals/stories/run.mjs --id ID --data-class CLASS --replay-tape NEW_PRIVATE_PATH

All four processes exited 0; actual wire, owner and server assertions passed.
The reducer-input counts were:

| ID | minor | adult |
| --- | ---: | ---: |
| US-OWN-07 | 36 | 34 |
| US-OWN-20 | 5 | 6 |

Tapes stayed exclusive 0600 in an owned 0700 directory outside Git/artifacts.
The host records actual generated job IDs, state notifications, query/navigation/
dig/give/shown receipts and duplicate-admission suppression. No receipt is
invented. Timing-dependent state counts are observations, not fixed targets.

Stopped the owned Paper with `demo/server.sh down`; status and independent socket
connections verified all three ports closed. From `/`, executed each EXACT
shell-quoted saved replay command with an absolute
`minds/test-support/no-network.cjs` preload. All four exited 0 with
`status: passed` and matching 36/34/5/6 step counts, zero action/memory divergence.
Private tapes, raw transport traces and owner/body values are not published.

Current-source D1b custody required six new ordinary CLI executions, not a hash
refresh: OWN05/07/20 × minor/adult all exited 0. Actual command output and full
source manifests are retained in `reply-filter/d1b-product-stories.jsonl`;
previous results remain in Git history. Roof thresholds/RTT and all gates are
unchanged. Roof replay itself remains unsupported by this leaf.

## Test boundaries

`evals/test/replay-product-transfer.test.mjs` uses synthetic transports to cover
both classes/kinds, full output parity and first divergence, actual receipt
ordering, duplicate admission, pre-effect capture failure, receive fault latching,
late success/rejection and private-file/guarded CLI behavior. Existing follow
controls retain synchronous/reentrant observer and custody-revocation fences.
These controls are not physical Paper evidence; the four captures above are.

At the original transfer qualification, the catalog had 75 entries: 30 executable
(24 mind + five script + unsupported OWN05), and 45 manual non-executions.
Integrating the landed roof leaf brings the current census to 25 mind + five
script + zero unsupported, with the same 45 manual non-executions. Historical
aggregate results retain their original set. Every-current-story and world
replay acceptance stay open; no global launch or physical-score gate is weakened.
