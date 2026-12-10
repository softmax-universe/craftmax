# Paper recipe acts

Required invariants

- `optional-acts.craft` and `optional-acts.smelt` default to false. Only enabled
  operations appear in `body.appeared.capabilities.ops`; disabled requests refuse
  `unsupported`. The ordinary single-task, Stop, disconnect, claim and deadline
  fences apply to both acts.
- Only carried, plain items are consumed. No automatic chest withdrawal,
  gathering, equipment selection, recursive recipes or workstation placement.
  Named/component-bearing inputs are preserved rather than silently stripped.
- `mc.craft` requests output count, rounded up to whole recipe executions. Resolve
  registered `minecraft:` shaped/shapeless/stonecutting recipes deterministically.
  Shaped grids wider/taller than two and shapeless grids over four ingredients
  need a crafting table; stonecutting needs a stonecutter. No table is needed for
  2x2 crafting. Preserve crafting remainders and reserve capacity for all output.
- `mc.smelt.item` names the exact input material, never a substitutable recipe tag.
  Require an authorized, visible, unlocked, empty,
  non-burning furnace/blast furnace/smoker matching a registered CookingRecipe.
  Fuel is deliberately limited to carried plain coal/charcoal, one per started
  group of eight inputs; unused burn capacity is discarded. No XP is awarded.
- Smelting is a workstation-assisted detached transaction, not borrowed vanilla
  furnace slots: wait the recipe's cooking ticks and at least the corresponding
  wall time, then atomically exchange the complete input/fuel batch for output in
  helper inventory. The shared furnace stays untouched. There is no partial
  output, pending world job, fuel debt or cleanup obligation on Stop/timeout.
  This reference adapter behavior is not a claim of native player furnace parity.
- Workstations must be loaded, within four blocks of both body and eye, visible
  and in claim. Never inspect unclaimed/unloaded cells. Reject `no_workstation`
  when no accessible idle station can execute an otherwise feasible recipe.
- `missing_materials`, `inventory_full` and `no_workstation` never mutate inventory.
  Owner-attributed workstation interaction and CraftItemEvent protection callbacks
  precede the final snapshot/policy/deadline fence. Cooking rechecks unchanged
  inventory and station throughout the wait and repeats protection before commit.

Suggested verification mechanism

    (cd adapter && ./gradlew --no-daemon test check jar)
    CRAFTMAX_CRAFT=true CRAFTMAX_SMELT=true demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_RECIPE_PAPER=enabled node --test --test-name-pattern='Paper craft|Paper smelt' driver/smoke/recipes-paper.test.mjs

Use an owned disposable CRAFTMAX_STATE and explicit free ports. Stop that server,
unset both opt-ins, restart, and run with `CRAFTMAX_RECIPE_PAPER=disabled` and
`--test-name-pattern=disabled` to check defaults. `.github/workflows/paper-recipes.yml`
runs both configurations independently of the existing fast core smoke.
