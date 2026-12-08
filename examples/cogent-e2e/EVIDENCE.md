# CM-2 execution evidence (implementation checkpoint)

Executed on Linux, Node v22.23.5, OpenJDK 21.0.13.1, sibling Coglet
`5e2a4a6f1fddfcfdeccfe89b4dc9fbf93bcf57bc`.

- `node examples/cogent-e2e/run.mjs --offline --coglet-dir ../coglet`
  returned exit 0 and `status: passed`, paths `recall`, `synthesis-hot-load`,
  `ticket-refresh`, `ticketLines: 1`.
- `(cd adapter && JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew --no-daemon test jar)`:
  BUILD SUCCESSFUL, 11 actionable tasks (7 executed, 4 from cache).
- `demo/server.sh up` downloaded checksum-pinned `paper-1.21.8-60.jar` and
  started the adapter. `node examples/cogent-e2e/run.mjs --disposable
  --coglet-dir ../coglet --out <fresh-private-output>` returned exit 0 and
  `status: passed`, mode `paper`, all three paths, one JSONL ticket.
  This included two live executions of the synthesized marker tour, duplicate
  ticket suppression, real Paper restart with `CRAFTMAX_COLLECT=true`, refreshed
  `mc_collect` registration, owner-observed ticket chat, and persistent resolution.
- `npm --prefix connector test`: 223 tests, 222 pass, 0 fail, 1 optional skip.
- `npm --prefix driver test`: 1592 tests, 1589 pass, 2 fail, 1 skip.
  Failures: `AST census admits only exact reviewed module, invocation and import
  identities` and `control: comments, whitespace and comment send/import decoys
  do not alter identities`. New example socket/send sites require independent
  census review, not a blanket exclusion or automatic blessed snapshot.

Not yet verified at this checkpoint: new dedicated CI workflow execution,
interactive CLI exercise, adversarial regressions, doctor, independent exact-head
review/vet, all required PR checks, or merge. This is not final acceptance.

The first Paper attempt failed because the backend demanded a new state sample
AFTER the RPC reply. Paper emits changed state and may deliver post-action state
before the reply. The corrected pre-dispatch sample fence passed the second live
run. Do not remove the fence or fabricate fresh timestamps.
