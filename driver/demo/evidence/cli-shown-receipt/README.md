# CLI shown-receipt convergence (main-fix)

Required invariant: a real CLI action's fresh owner-client line must equal its
correlated adapter `shown` receipt and audit result. World, hand and helper views
remain independent. Mandatory host filtering and adapter authorization stay on.

Suggested mechanism: compare the exact displayed helper name plus `evidence.shown`
against only owner lines observed after the CLI action boundary. Do not give CLI
arguments trusted template authority just to retain requested prose.

Raw runs (owned disposable Paper 1.21.8; no model/provider):

- Baseline e82d7d34efb835a3fad4ad6762d53ba97693802c, baseline-tls.log:
  first six story steps pass; seventh fails observation convergence. Actual owner
  and audit show the reviewed fallback, not `Terminal drive verified.`
- Intermediate fixed-ws.log retains the first assertion attempt's failure:
  authenticated body name already includes `[AI]`; adding it twice is wrong.
- verified-{ws,wss,tls}.log: all seven story steps plus parent pass per transport
  (8 tests, 0 failures/skips each). CLI receipt, owner and audit match exactly;
  block/hand checks remain. Each run owns fresh state and tears Paper down in EXIT.

Validation: focused text safety + new observation assertions 98/98; census + new
assertions 26/26; full driver 963/963; offline owner-text/owner-reply/filter 30/30;
adapter Gradle test jar BUILD SUCCESSFUL; repoptimizer doctor --run-probes --quiz
98 PASS. Initial full driver run before installing minds dependencies failed six
missing-ajv imports; installed minds/evals and reran successfully.

Census delta: only fixture-only allay-demo AST/import and observation-only
shown-reply module (six calls, no send sites). No product reachability, send-site,
unsafe-send probe, runtime, adapter, contract, recording or authority changes.

This is a demo regression fix, not full #71 acceptance or story moderation rates.
