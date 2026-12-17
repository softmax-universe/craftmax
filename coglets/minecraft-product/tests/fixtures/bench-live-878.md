# Bench #878 captured evidence

`bench-live-878.json` is a lossless projection of the non-air cells and action
receipts from an isolated disposable Fabric flat-world run, not authored model
output. Air cells, body-state polling and other event rows are deliberately
omitted. Dense scans each contained 550 unique cells. The initial scan was all
air; the final scan had four oak logs, eight seat planks, four back planks.

- Product revision: `0a8ab2ba9dd3ee56bb6c3b5ee651e50676f5a1d1`
- Train revision: `01e9b71d4a2ecc81de9722757d7d93cfeb6b513f`
- Run: `2026-12-17T10-57-11.651Z`
- Independent verdict: passed, `independent-world-observation`
- Gates: passed, first reply 379 ms, first action 2991 ms, redundant query spin 1,
  no zombie goals or defects.
- Four supports: x=247/250, y=77, z=7/8; seat x=247..250,y=78,z=7..8;
  back x=247..250,y=79,z=8. Successful adapter effects equal independently
  scanned final blocks. Initial out-of-reach/occupied refusals are retained.

Acquisition command on the train runner (keys supplied by existing broker;
no credential exported to GitHub):

    MC_PORT=26865 FABRIC_MC_PORT=26866 RCON_PORT=26875 ADAPTER_PORT=26880 \
    LLM_MODEL=gpt-5.4 CRAFTMAX_PLAYER=Bench878Bot \
    token-broker exec --scope user/openai-bb-phone --reason 'craftmax #878 isolated bench regression' -- \
    node bin/craftmax-train.mjs run-once --craftmax-repo /home/ubuntu/bench-878 \
      --branch fix/878-bench-seat --skip-build --suite L1 --episode park-bench \
      --world flat --origin http://127.0.0.1:26800 \
      --state-dir /home/ubuntu/bench-878-evidence --timeout 180 \
      --max-usd-per-day 2 --estimated-usd-per-run 0.25

The native release companion was rebuilt from that product revision before
running. Original byte-for-byte observation, rubric, events and episode report
are archived in `../evidence/bench-acquisition-878.tar.gz` (19 KB compressed).
The original remote paths remain historical identities, not dependencies on a
reviewer's access to the train runner.

Run `python3 scripts/check_bench_acquisition.py` from the repository root to
validate dense scan bounds/coverage, identity, episode boundaries, report gates,
receipts and the exact compact projection. This also runs in the Rust bench test.
To replay the unchanged independent verifier, check out the train revision above
and run `python3 scripts/check_bench_acquisition.py --train-repo ../craftmax-train`.
It recreates the operator wrapper from `live-verification.mjs:195-200` (raw stored
observations omit its source/mode/artifact fields), substitutes a local archived
artifact URL and checks rejection of missing coverage, a missing rear seat cell,
a foreign run and a model-source observation. This revalidates captured evidence;
it does not claim a new live run.

Limits: this one episode is not a full-suite acceptance or reliability estimate.
The train deliberately reports top-level `passed:false` for `--episode` filters
(`src/escalation.mjs:117-118`) even when that episode and all its gates pass;
`liveProven:false` is always emitted by the captured verifier
(`curriculum/verification.mjs:194`). Neither flag is rewritten here.

The offline Rust tests replay a decision authored from the captured footprint,
check sequential dispatch/receipt continuation, a refused support, and negative
controls for every missing cell (including the historical missing rear seat).
They are not fresh inference or physical execution. The prompt-contract test
fails without the product guidance change; replay alone cannot prove a prompt
improves model reliability. Later test/doc-only commits do not change the product
binary exercised by this run.
