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
#[derive(Default)]
struct Regions { opened: Vec<Box3>, solid: Vec<Box3> }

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
/// Doors, glazing and fittings belong in an opening; they do not wall it up.
fn fitting(block: &str) -> bool {
    ["_door", "_trapdoor", "_fence_gate", "_pane", "_carpet", "torch", ":ladder", ":iron_bars"]
        .iter().any(|suffix| block.ends_with(suffix))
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
            if matches!(name, "cut_opening" | "stairs") && *op == "mc.clear_area" {
                regions.opened.push(cells);
            }
            if matches!(name, "fill_area" | "hollow_box") && *op == "mc.fill_area"
                && !args["block"].as_str().is_some_and(fitting) {
                if args["hollow"] == true { regions.solid.extend(faces(cells)); }
                else { regions.solid.push(cells); }
            }
        }
        self.steps.push(regions);
    }

    /// O(S^2) interval comparisons. Earlier walls and floors may be cut; later
    /// fills may not cover an opening, even if a still later step would recut it.
    pub(crate) fn validate(&self) -> Result<(), ValidationError> {
        for (i, earlier) in self.steps.iter().enumerate().filter(|(_, s)| !s.opened.is_empty()) {
            for (j, later) in self.steps.iter().enumerate().skip(i + 1) {
                if earlier.opened.iter().any(|&a| later.solid.iter().any(|&b| intersects(a, b))) {
                    return Err(field_error(format!("steps[{j}]: later fill_area/hollow_box seals the opening or stair clearance of steps[{i}]; build shells and fills before cut_opening and stairs")));
                }
            }
        }
        Ok(())
    }
}
