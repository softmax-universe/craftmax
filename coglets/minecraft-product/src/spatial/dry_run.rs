//! Bounded interval verification of authored build-plan order, not a voxel world.
//! At most 512 adapter operations are retained; no blueprint or block catalog is loaded.
use super::Ops;
use crate::geometry::{ValidationError, field_error};
use crate::Value;

pub(crate) type Box3 = ([i64; 3], [i64; 3]);

pub(crate) fn bounds(v: &Value) -> Option<Box3> {
    let point = |key: &str| -> Option<[i64; 3]> {
        Some([v[key]["x"].as_i64()?, v[key]["y"].as_i64()?, v[key]["z"].as_i64()?])
    };
    let (lo, hi) = (point("min")?, point("max")?);
    (0..3).all(|a| lo[a] <= hi[a]).then_some((lo, hi))
}

/// A flight beginning horizontally inside an overlapping story is an interior
/// connection even when its first tread is on the adjacent lower floor.
pub(super) fn overlaps_flight((lo, hi): Box3, start: [i64; 3], rise: i64) -> bool {
    lo[1] <= start[1] + rise + 2 && start[1] <= hi[1]
        && [0, 2].iter().all(|&a| lo[a] < start[a] && start[a] < hi[a])
}

#[derive(Default)]
pub(crate) struct DryRun {
    steps: Vec<Regions>,
}
#[derive(Default)]
struct Regions { protected: Vec<Box3>, solid: Vec<Box3> }

fn region(v: &Value) -> Box3 {
    let lo = ["x", "y", "z"].map(|a| v[a].as_i64().expect("compiled coordinate"));
    let far = ["x2", "y2", "z2"].map(|a| v[a].as_i64());
    let hi: [i64; 3] = std::array::from_fn(|a| far[a].unwrap_or(lo[a]));
    (std::array::from_fn(|a| lo[a].min(hi[a])), std::array::from_fn(|a| lo[a].max(hi[a])))
}
fn intersects((a, b): Box3, (c, d): Box3) -> bool {
    (0..3).all(|i| a[i] <= d[i] && c[i] <= b[i])
}
fn faces((lo, hi): Box3) -> Vec<Box3> {
    (0..3).flat_map(|axis| [lo[axis], hi[axis]].map(|n| {
        let (mut a, mut b) = (lo, hi);
        a[axis] = n; b[axis] = n;
        (a, b)
    })).collect()
}
impl DryRun {
    /// Consume validated expansions while their source primitive is still known.
    /// Hollow-box expansion already honors optional/skip floor and roof flags.
    pub(crate) fn record(&mut self, name: &str, ops: &Ops) {
        let mut regions = Regions::default();
        for (op, args) in ops {
            if matches!(name, "cut_opening" | "stairs") && *op == "mc.clear_area" {
                regions.protected.push(region(args));
            }
            // Keep tread/turn-landing cells too, but only for headroom-clearing flights.
            if name == "stairs" && *op == "mc.place" && ops.iter().any(|(op, _)| *op == "mc.clear_area") {
                regions.protected.push(region(args));
            }
            if matches!(name, "fill_area" | "hollow_box") && *op == "mc.fill_area" {
                let b = region(args);
                if args["hollow"] == true { regions.solid.extend(faces(b)); }
                else { regions.solid.push(b); }
            }
        }
        self.steps.push(regions);
    }

    /// O(S²) interval comparisons: dimensions/rise and expansion are bounded by
    /// the actor compiler. Earlier shells may be cut; later shells may not seal
    /// an authored opening. This intentionally rejects even a later repair cut.
    pub(crate) fn validate(&self) -> Result<(), ValidationError> {
        for (i, earlier) in self.steps.iter().enumerate() {
            for (j, later) in self.steps.iter().enumerate().skip(i + 1) {
                if earlier.protected.iter().any(|&a| later.solid.iter().any(|&b| intersects(a, b))) {
                    return Err(field_error(format!("steps[{j}]: later fill_area/hollow_box seals opening or stair clearance from steps[{i}]; build shells before cutting openings and stairs")));
                }
            }
        }
        Ok(())
    }
}
