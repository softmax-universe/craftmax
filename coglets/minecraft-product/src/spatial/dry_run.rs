//! Bounded interval verification of authored build-plan order, not a voxel world.
//! At most 512 adapter operations are recorded; no blueprint or block catalog is loaded.
use super::Ops;
use crate::Value;
use crate::geometry::{ValidationError, field_error};

pub(crate) type Box3 = ([i64; 3], [i64; 3]);

/// Inclusive `{min,max}` bounds, as in structure-query evidence.
pub(crate) fn bounds(v: &Value) -> Option<Box3> {
    let point = |key: &str| -> Option<[i64; 3]> {
        Some([v[key]["x"].as_i64()?, v[key]["y"].as_i64()?, v[key]["z"].as_i64()?])
    };
    let (lo, hi) = (point("min")?, point("max")?);
    (0..3).all(|a| lo[a] <= hi[a]).then_some((lo, hi))
}

/// A flight starting horizontally inside a story it reaches is an interior
/// connection, even when its first tread is on the adjacent lower floor. A start
/// in the floor or roof layer itself is not (it replaces that layer).
pub(super) fn overlaps_flight((lo, hi): Box3, start: [i64; 3], rise: i64) -> bool {
    lo[1] <= start[1] + rise + 2 && start[1] != lo[1] && start[1] < hi[1]
        && [0, 2].iter().all(|&a| lo[a] < start[a] && start[a] < hi[a])
}

/// Per primitive step: cells it opens, and cells a later structural fill covers.
/// Openings distinguish `cut_opening` from stair clearance. Only authored
/// `fill_area` fittings or explicit overwrite repairs may cover a cut.
#[derive(Default)]
struct Regions { opened: Vec<(Box3, bool)>, solid: Vec<(Box3, bool)> }

#[derive(Default)]
pub(crate) struct DryRun {
    steps: Vec<Regions>,
}

fn region(v: &Value) -> Option<Box3> {
    let lo = [v["x"].as_i64()?, v["y"].as_i64()?, v["z"].as_i64()?];
    let far = ["x2", "y2", "z2"].map(|a| v[a].as_i64());
    let hi: [i64; 3] = std::array::from_fn(|a| far[a].unwrap_or(lo[a]));
    Some((std::array::from_fn(|a| lo[a].min(hi[a])), std::array::from_fn(|a| lo[a].max(hi[a]))))
}
fn ends_with_any(block: &str, suffixes: &[&str]) -> bool {
    suffixes.iter().any(|suffix| block.ends_with(suffix))
}
fn intersects((a, b): Box3, (c, d): Box3) -> bool {
    (0..3).all(|i| a[i] <= d[i] && c[i] <= b[i])
}
fn faces((lo, hi): Box3) -> impl Iterator<Item = Box3> {
    (0..3).flat_map(move |axis| [lo[axis], hi[axis]].map(|n| {
        let (mut a, mut b) = (lo, hi);
        a[axis] = n;
        b[axis] = n;
        (a, b)
    }))
}

impl DryRun {
    /// Record one expanded primitive while its macro name is still known.
    /// `hollow_box` expansion already honors absent or skipped floors and roofs.
    /// A stair with `clear_headroom` opens its entry, treads, headroom and exit.
    pub(crate) fn record(&mut self, name: &str, ops: &Ops) {
        let mut regions = Regions::default();
        for (op, args) in ops {
            let Some(cells) = region(args) else { continue };
            if matches!(name, "cut_opening" | "wall_opening" | "stairs") && *op == "mc.clear_area" {
                regions.opened.push((cells, matches!(name, "cut_opening" | "wall_opening")));
            }
            let block = args["block"].as_str().unwrap_or_default();
            if matches!(name, "fill_area" | "hollow_box" | "wall_opening") && *op == "mc.fill_area"
                && !ends_with_any(block, &["torch", "_carpet"]) {
                let fitting = ends_with_any(block, &["_door", "_trapdoor", "_fence_gate", "_pane", ":ladder", ":iron_bars"]);
                let may_cover_cut = (name == "fill_area" && (fitting || args["mode"] == "overwrite")) || name == "wall_opening";
                if args["hollow"] == true { regions.solid.extend(faces(cells).map(|face| (face, may_cover_cut))); }
                else { regions.solid.push((cells, may_cover_cut)); }
            }
        }
        self.steps.push(regions);
    }

    /// O(S^2) interval comparisons. Earlier walls and floors may be cut; later
    /// shells and ordinary fills may not seal cuts, even if later recut. Explicit
    /// overwrite fills may repair cuts; no structural fill may seal a flight.
    pub(crate) fn validate(&self) -> Result<(), ValidationError> {
        for (i, earlier) in self.steps.iter().enumerate().filter(|(_, s)| !s.opened.is_empty()) {
            for (j, later) in self.steps.iter().enumerate().skip(i + 1) {
                if earlier.opened.iter().any(|&(a, opening)| later.solid.iter()
                    .any(|&(b, may_cover_cut)| !(opening && may_cover_cut) && intersects(a, b))) {
                    return Err(field_error(format!("steps[{j}]: later fill_area/hollow_box seals the opening or stair clearance of steps[{i}]; build shells and fills before cut_opening and stairs; only explicit fill_area mode=overwrite may patch a cut_opening, never stair clearance")));
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{Step, skill};
    use serde_json::{Value, json};

    fn step(name: &str, args: Value) -> Value {
        json!({"skill":name,"args_json":args})
    }
    fn compiles(steps: Vec<Value>) -> bool {
        skill(&Step { skill:"build_plan".into(), args_json:json!({"steps":steps}).to_string() }).is_ok()
    }
    fn opening(x: i64) -> Value {
        step("cut_opening", json!({"x":x,"y":65,"z":0,"x2":x,"y2":66,"z2":0}))
    }
    fn fill(x: i64, mode: Option<&str>, hollow: bool) -> Value {
        let mut args = json!({"x":x,"y":65,"z":0,"x2":x,"y2":66,"z2":0,
            "block":"minecraft:oak_planks","hollow":hollow});
        if let Some(mode) = mode { args["mode"] = json!(mode); }
        step("fill_area", args)
    }

    // behavior: build-plan.openings-stay-open
    #[test]
    fn window_relocation_allows_explicit_overwrite_patch() {
        let glazing = step("fill_area", json!({"x":4,"y":65,"z":0,"x2":4,"y2":66,"z2":0,
            "block":"minecraft:glass_pane"}));
        assert!(compiles(vec![opening(1), fill(1, Some("overwrite"), false), opening(4), glazing]));
        // An existing fixture can also be replaced directly, without a preliminary cut.
        assert!(compiles(vec![fill(1, Some("overwrite"), false)]));
    }

    #[test]
    fn only_explicit_overwrite_can_patch_a_cut() {
        for hollow in [false, true] {
            for mode in [None, Some("replace_air"), Some("replace_natural"), Some("overwrite")] {
                assert_eq!(compiles(vec![opening(1), fill(1, mode, hollow)]), mode == Some("overwrite"),
                    "mode={mode:?}, hollow={hollow}");
            }
        }
    }

    #[test]
    fn shells_and_all_fill_modes_still_preserve_clearance() {
        for wall in ["minecraft:oak_planks", "minecraft:glass_pane"] {
            let shell = step("hollow_box", json!({"x":0,"y":64,"z":0,"width":9,"depth":9,"height":5,
                "wall":wall}));
            assert!(!compiles(vec![opening(1), shell]));
        }
        let stairs = step("stairs", json!({"x":2,"y":65,"z":0,"facing":"east","rise":4,
            "block":"minecraft:oak_stairs","clear_headroom":true}));
        for mode in [None, Some("replace_air"), Some("replace_natural"), Some("overwrite")] {
            for block in ["minecraft:oak_planks", "minecraft:glass_pane"] {
                let mut patch = fill(2, mode, false);
                patch["args_json"]["block"] = json!(block);
                assert!(!compiles(vec![stairs.clone(), patch]), "mode={mode:?}, block={block}");
            }
        }
    }
}
