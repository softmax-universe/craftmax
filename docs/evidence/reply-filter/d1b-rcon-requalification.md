# D1b qualification after RCON dispatch custody

Required invariant: the canonical six executions must qualify actual current
product source. Historical observations keep their original bytes and source
identity; a hash-only refresh is not qualification.

## Diagnosis and retained history

Main `8ee18f31` (#326) adds the optional `admit` callback to `Rcon.run`. The
callback is checked when the serialized command dispatches, before `#exec`;
existing callers default to `true`. This is a real source change even though
ordinary story callers retain their prior behavior. It is the only changed path
in the D1b source manifest relative to pre-#326 main `2464a1e3`.

The unchanged D1b test reproduced 53 passes and one failure: current
`driver/src/rcon.mjs` SHA-256 `c43ff2bbf5524ea1ec9e2065eed3440dfe0bd3ec45aeb15a47fc2a0aa764cec3`
versus captured `02abe150f6d7016a37568652e99a5c94b0ad40dd44b9f59ff00e6fb525e66b8d`.
The previous canonical file is copied byte-for-byte to
`d1b-main-2464a1e3-product-stories.jsonl`; a new retained-source table row validates
its complete original manifest against that Git object. No historical record,
current-source assertion, source path scope or throughput threshold is relaxed.

## Fresh execution

On 2026-12-12, source `8ee18f31`, built adapter/protection jars and started a fresh
owned loopback Paper 1.21.8 build 60 fixture. Ports: 31665/31675/31680; optional
fill enabled with YAML boolean `true`. No live model/provider was selected.
All six ordinary public CLI commands exited 0 with empty stderr and passed the
existing `checkStoryExecution` wire/owner/server checks. Each row retains the
complete 731-path source manifest, checked unchanged after all executions.

| ID | Class | CLI wall ms | Required blocks/min | Optional blocks/min |
| --- | --- | ---: | ---: | ---: |
| US-OWN-05 | minor | 166669 | 142.51 | 224.25 |
| US-OWN-05 | adult | 162844 | 144.27 | 224.08 |
| US-OWN-07 | minor | 12314 | n/a | n/a |
| US-OWN-07 | adult | 12248 | n/a | n/a |
| US-OWN-20 | minor | 2263 | n/a | n/a |
| US-OWN-20 | adult | 2321 | n/a | n/a |

OWN05 used 150 ms added RTT and passed unchanged 120/150 blocks/min thresholds,
with 400 exact cells, source/helper empty, no drops and identical server worlds.
OWN07 gave three oak logs; OWN20 gave sixteen cobblestone. Both classes retained
matching receipts, owner/server inventory conservation, zero violations and zero
model calls. The fixture was stopped; all three ports reported closed.
These are qualification results, not evidence of a CI or product speedup.

## Reproduce

Suggested mechanism (use a fresh owned state directory):

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
npm --prefix evals ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
export CRAFTMAX_STATE="$PWD/.local-d1b-rcon" MC_PORT=31665 RCON_PORT=31675 ADAPTER_PORT=31680
export CRAFTMAX_FILL_AREA=true
demo/server.sh up
eval "$(demo/server.sh env)"
for id in US-OWN-05 US-OWN-07 US-OWN-20; do
  for class in minor adult; do
    node evals/stories/run.mjs --id "$id" --data-class "$class"
  done
done
demo/server.sh down
demo/server.sh status
node --test evals/test/d1b-product-evidence.test.mjs
npm --prefix evals test
CRAFTMAX_GATE_BASE=8ee18f319a669b64f96e70704da6855d91d01083 bash scripts/check.sh fast
repopt doctor . --run-probes --quiz
```

The capture followed `evals/stories/d1-evidence.mjs`'s serial `spawnSync` mechanism,
using exactly the manifest paths from the unchanged D1b test; raw stdout/stderr and
exit status were retained per command. All six rows were validated before
promoting the fresh file to `d1b-product-stories.jsonl`.
