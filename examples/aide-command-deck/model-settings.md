# Model settings reload and recovery

Required invariants:

- Persist last accepted models before installing a tentative registry. Recover this write-ahead copy before the launcher's first registry parse, or fail closed on filesystem errors. Rollback/recovery atomically replace the registry, never truncate it in place. Remove the copy only after qualified Speaker readiness commits or the accepted registry is restored. A refused Apply must never become the startup selection.
- Controller-owned readiness is not the synchronous spawn attempt. Keep Factory's accepted environment until commit; preserve admitted builders through rollback. Fence deferred Speaker deliveries until qualification or qualified restoration.
- A timeout/disconnect is an unknown chat outcome, not a refusal. Retain admission custody until the exact Controller Speaker event arrives. If it never arrives, the Apply error instructs restarting only Command Deck; Paper stays running. Never replay the uncertain chat. Unrelated completed work cannot retire it.
- A delayed settings GET cannot supersede newer SSE state or local edits. Keep provider presets, Host/Origin fences and all existing work/safety gates.
- Model IDs containing credentials, credential-like strings or ill-formed Unicode are rejected before saving, never silently rewritten by diagnostics or environment encoding. Bounded JSON requests require the exact JSON media type and decode UTF-8 once across chunk boundaries; malformed encoding refuses before Apply.
- Apply responses cannot replace newer accepted SSE selections, even before a queued render. Relay timeouts release transport callbacks but retain settings custody until the exact Speaker event.

Suggested verification: pure Node `test/{settings,ui,shutdown}.test.mjs` covers rejected-candidate restart with failed rollback writes, fail-closed startup recovery, timeout/backend/frontend loss, exact-event retirement and delayed GET after newer SSE. `test/v4-model-settings.test.mjs` additionally checks actual pinned Controller launch arguments when `AIDE2_HARNESS_V4` is provisioned; it doubles Pi transport and is not physical or live-model proof.