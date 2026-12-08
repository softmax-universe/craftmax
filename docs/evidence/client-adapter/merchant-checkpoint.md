# Merchant trading implementation checkpoint (not accepted or shipped)

Branch: `feat/client-merchant-trading`; implementation head before this checkpoint: `fdf1ffcf569edc6df2cb2c007baeed14b4de3369`.

Required invariant: advertise only enabled schema-validated native merchant operations; disclose visible real offers; purchase exactly one matching offer; prove exact authoritative whole-inventory delta; retain policy/reach/target and native continuation custody; do not weaken Paper protection.

Suggested mechanism: reuse the pinned upstream `trade` body act through the existing task port, bound native menus/clicks and explicit inventory synchronization, permanently retire interrupted merchant actors. This is not a mandatory implementation recipe.

Executed in an owned disposable Paper 1.21.8 fixture with clean upstream `5effc0c6668f554775ab3b50255d4ef414305e9a` and its postinstall Mineflayer patches:

- `COWORLD_DIR="$PWD/coworld-source" bash driver/spike/client-trade.sh`: passed visible native offers, one purchase, inbound synchronized exact delta (bread +3, emerald -2), independent RCON inventory assertions, immutable replay, initial policy refusal and empty cursor/menu. Earlier failing attempts were not acceptance evidence.
- `node --test driver/test/client-survival-trade.test.mjs`: 5 tests passed.
- `bash scripts/check.sh fast`: passed 135 metrics (jobs/stories not run).
- `repopt doctor . --run-probes`: rerun after installing evals dependencies; inspect run log before claiming final pass.
- Full `npm --prefix driver test` exposed failures and is not claimed green. Must inspect failures and rerun on final head.

Independent cold review of exact `fdf1ffc` requested changes, with executable in-memory reproductions:

1. Motion packets within .05 of origin bypass current policy, cancellation/deadline and retirement. The native physics/control/pathfinder boundary and unsent prediction rollback are missing. A .02 position change was sent after revocation and after cleanup_failed retirement. Fence final motion effects and preserve no movement authority after retirement. Reuse established crafting motion guards if appropriate.
2. Merchant reach/LOS/custody are computed before synchronous policy callbacks; the final check does not revalidate merchant position/cell/visibility. Moving the merchant from allowed x=2 to forbidden x=3 during a callback allowed the output purchase packet before later failure. Snapshot/revalidate target custody after callbacks immediately before effect transmission.

Next: fix both findings with failing regression probes first; add native fault cases (mid-transaction policy, Stop/deadline, changed offers); inspect full driver failures; update source census; document enabled profile; final exact-head independent review; open PR and land only with all required CI green. No PR or main landing is claimed by this checkpoint.
