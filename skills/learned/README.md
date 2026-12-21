# Pip Starter Learned Skill Library (`js-sandbox-v1`)

Pre-built, verified `js-sandbox-v1` skills for **Pip** (`coglets/minecraft-product` + `examples/coglet-companion`), derived from live CraftMax demo transcripts, CoWorld Minecraft bot parity (`docs/ideas/coworld-act-parity.md`), and Loopy/Wayfolk (`skills/cogent/`).

## Persistence Layout
- **Repo-bundled starter library (read-only seed):** `skills/learned/` (`manifest.json` + `<id>.js`)
- **Persistent user/runtime skill library (read/write):** `${CRAFTMAX_LEARNED_SKILLS_DIR:-~/.local/share/craftmax/skills/learned}/`
  - Stores both starter overrides and newly Factory-synthesized skills as content-addressed `<id>.js` + `<id>.json` (or `manifest.json`) verified against `sha256:<hex>` before execution.
- Each `manifest.json` entry's `recipe` object matches `coglets/minecraft-product/src/learned.rs`'s strict `#[serde(deny_unknown_fields)]` `Recipe` contract (`kind: "script"`, `id: "learned_[a-z_]+"`, `target: "js-sandbox-v1"`, `digest: "sha256:..."`, `params_schema`).

## Included Skills (21 total — fits inside `minecraft-product`'s 32-skill cap)
| Skill ID | Category | Required Ops | Origin |
|---|---|---|---|
| `learned_dig_pit` | excavation | `mc.query, mc.goto, mc.clear_area` | `live-transcripts:run.ywDcbGe5,run.XQqEvHeF` |
| `learned_dig_tunnel` | excavation | `mc.query, mc.goto, mc.clear_area` | `live-transcripts:run.ywDcbGe5` |
| `learned_dig_staircase` | excavation | `mc.goto, mc.clear_area, mc.place` | `coworld:mine-down-safely,to_surface` |
| `learned_clear_trees` | excavation | `mc.query, mc.goto, mc.clear_area, mc.dig` | `live-transcripts:run.l8faWXfE,run.QJHQv9xa,run.W3vfQa1V` |
| `learned_fell_and_replant` | excavation | `mc.query, mc.goto, mc.dig, mc.place` | `loopy:skills/cogent/fell-and-replant.js` |
| `learned_clear_foliage` | excavation | `mc.query, mc.clear_area` | `live-transcripts:run.W3vfQa1V` |
| `learned_vein_mine` | excavation | `mc.query, mc.goto, mc.dig` | `coworld:coworld-act-parity.md#PR-D` |
| `learned_build_road` | infrastructure | `mc.query, mc.goto, mc.clear_area, mc.fill_area` | `live-transcripts:run.QJHQv9xa` |
| `learned_build_bridge` | infrastructure | `mc.goto, mc.fill_area, mc.place` | `coworld:coworld-act-parity.md#PR-B` |
| `learned_pillar_up` | infrastructure | `mc.goto, mc.place` | `coworld:coworld-act-parity.md#PR-B` |
| `learned_build_fence_pen` | infrastructure | `mc.query, mc.goto, mc.fill_area, mc.place` | `live-transcripts:run.0hdNqk9N` |
| `learned_build_cabin` | architecture | `mc.query, mc.goto, mc.clear_area, mc.fill_area, mc.dig, mc.place` | `live-transcripts:run.4QEYjmQx,run.XQqEvHeF,run.hWpVLinF` |
| `learned_build_tower` | architecture | `mc.query, mc.goto, mc.fill_area, mc.dig, mc.place` | `live-transcripts:run.hWpVLinF,run.dslEEArt` |
| `learned_build_fireplace` | architecture | `mc.goto, mc.place` | `live-transcripts:run.hWpVLinF` |
| `learned_furnish_room` | architecture | `mc.goto, mc.place` | `live-transcripts:run.4QEYjmQx,run.hWpVLinF` |
| `learned_seal_liquid` | survival | `mc.query, mc.goto, mc.place` | `live-transcripts:run.XQqEvHeF;loopy:seal_lava.js;coworld:PR-A` |
| `learned_unstick` | survival | `mc.query, mc.goto` | `loopy:skills/cogent/unstick.js;coworld:PR-A` |
| `learned_haul_items` | logistics | `mc.goto, mc.take, mc.store` | `loopy:skills/cogent/haul.js;docs/ideas/skill-haul.md` |
| `learned_collect_drops` | logistics | `mc.query, mc.goto, mc.pickup` | `loopy:recover-dropped-gear.js;docs/ideas/skill-small-jobs.md` |
| `learned_patrol_waypoints` | movement | `mc.goto` | `loopy:skills/cogent/navigate-waypoints.js;learned.rs` |
| `learned_dance_bob` | movement | `mc.query, mc.goto` | `live-transcripts:run.XQqEvHeF,run.0hdNqk9N` |

## Offline Verification
Run the schema + `coglet/sdk/factory-runtime` `trialSkill` suite:
```sh
node --test skills/learned/tests/validate-and-trial.test.mjs
```
