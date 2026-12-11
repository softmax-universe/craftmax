# Hosted draft design (CB-8)

Host-side API: `textTo3D({prompt, policy, provider, size, caps, log})`.
`createReplicateProvider({token})` implements submit, deadline polling and bounded
GLB download. The reducer never imports this module. No hosted call runs in CI.

Expose `DESIGN_TOOLS` and dispatch the model's explicit tool call through
`runDesignTool(name, args, trustedContext)` from `tools.js`. DSL and hosted paths
return the same canonical CB-1 artifact. No keyword intent router is used.
Policy, provider, caps, identities (trusted owner/online player names) and logging belong to authenticated host context, not tool
arguments. Only the filtered build prompt and fixed style words go to Replicate;
identity, owner chat history and world state are not request inputs. Minor prompts
pass the existing reply filter first (closed-vocabulary mode refuses free prose).

Required invariant: outputs are drafts, not build authority. Feed the artifact
through CB-4 critique (`../design/critique.README.md`), render it for CB-5 preview
(`../../connector/creative-build.README.md`), and use the owner-confirmed mc_build
lease. Never auto-approve generated artifacts or bypass stock/claim/reach checks.
This module is an embedding API, not automatic Deck/AIDE registration.

Models: pinned flux-schnell -> TRELLIS; only failed/canceled mesh predictions
use hunyuan3d-2 fallback. Defaults: 240 seconds, importer file-size ceiling,
US$0.25 estimated submission budget; callers may lower, never raise caps.
Estimates are conservative admission values, not guaranteed vendor invoices.
Each prediction (including failure) logs a cost estimate and prompt hash, not text.
No ambiguous POST is retried. Downloads send no bearer credential.

Offline verification:

    node --test minds/test/text3d*.test.js

The committed real cow recording includes a 533172-byte GLB, 215-cell imported
artifact and PNG. Replay asserts exact requests, artifact and GLB hash; four
rendered views are generated without network. Prior live capture used estimated
US$0.053 (flux 2833ms, TRELLIS 43499ms); this is not a billing reconciliation.

Opt-in live capture (never CI):

    token-broker exec --scope user/replicate --reason "CB-8 smoke" -- node evals/creative-text3d/live-smoke.mjs OUT_DIR

Keys are injected only as REPLICATE_API_TOKEN, never argv/files/logs. OUT_DIR
must not exist; it receives recorded responses, GLB, import/cost report and four
PNG views. Recordings contain the build prompt and temporary delivery URLs;
review them before committing. No live critic provider is chosen by this API.
