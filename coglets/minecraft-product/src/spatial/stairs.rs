//! Straight and turning stair flights, plus cross-step room containment.
//! Remembered aggregate build bounds are not room shells unless a step names them.
use super::anchor::bounds_arg;
use super::{Ops, clear, fields, flag, origin, point};
use crate::geometry::{ValidationError, field_error, placeable};
use crate::{Map, Value, bad, integer, json};

use super::dry_run::{Box3, DryRun, overlaps_flight};
type Dir = (i64, i64);

/// What one `build_plan` has established so far.
#[derive(Default)]
pub(crate) struct PlanGeometry {
    /// Remembered builds, then this plan's `hollow_box` steps named by `part_id`.
    pub(crate) builds: Vec<Value>,
    /// Number of remembered external builds at the start of this plan.
    external_build_count: usize,
    /// This plan's `hollow_box` shells (outer bounds).
    shells: Vec<Box3>,
    flights: Vec<(usize, Flight)>,
    pub(crate) dry_run: DryRun,
    /// Index of the next flattened primitive step.
    pub(crate) index: usize,
}

impl PlanGeometry {
    pub(crate) fn new(builds: &[Value]) -> Self {
        Self { builds: builds.to_vec(), external_build_count: builds.len(), ..Self::default() }
    }

    /// True iff `name` resolves (via reverse lookup matching `anchor.rs`) to an external remembered build.
    #[allow(dead_code)]
    pub(crate) fn is_external_ref(&self, name: &str) -> bool {
        self.builds.iter().rposition(|b| b["name"].as_str() == Some(name))
            .is_some_and(|i| i < self.external_build_count)
    }

    pub(crate) fn observe_shells(&mut self, shells: &[Box3]) {
        self.shells.extend_from_slice(shells);
    }

    /// Record an already compiled `hollow_box`; a repeated `part_id` means the latest box.
    /// Returns compact shell metadata `{bounds, wall, interior_y}`.
    pub(crate) fn record_shell(&mut self, m: &Map<String, Value>, part: Option<&str>) -> Result<Value, ValidationError> {
        let lo = origin(m)?;
        let hi = [lo[0] + integer(m, "width", 3, 32)? - 1,
            lo[1] + integer(m, "height", 3, 12)? - 1,
            lo[2] + integer(m, "depth", 3, 32)? - 1];
        let wall = m.get("wall").and_then(Value::as_str).unwrap_or("");
        // hollow_box always builds exterior walls strictly in [y0+1, y1-1], even when floor/roof are skipped.
        let shell = json!({
            "bounds": [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]],
            "wall": wall,
            "interior_y": [lo[1] + 1, hi[1] - 1],
        });
        self.shells.push((lo, hi));
        if let Some(name) = part {
            let mut shell_entry = shell.clone();
            shell_entry["id"] = json!(name);
            self.builds.push(json!({
                "name": name,
                "bounds": {"min": {"x":lo[0],"y":lo[1],"z":lo[2]}, "max": {"x":hi[0],"y":hi[1],"z":hi[2]}},
                "shells": [shell_entry],
            }));
        }
        Ok(shell)
    }

    pub(crate) fn stairs(&mut self, m: &Map<String, Value>) -> Result<Ops, ValidationError> {
        let (ops, flight) = compile(m, &self.builds, &self.shells)?;
        self.flights.push((self.index, flight));
        Ok(ops)
    }

    /// Run after every step has compiled: inspect all shells regardless of order.
    pub(crate) fn validate(&self) -> Result<(), ValidationError> {
        for (i, flight) in &self.flights {
            for &(lo, hi) in &self.shells {
                if !overlaps_flight((lo, hi), flight.start, flight.rise) || flight.route.fits(interior((lo, hi)), flight.clear) { continue; }
                let ([x, _, z], (dx, dz), rise) = (flight.start, flight.facing, flight.rise);
                if !flight.route.landings.is_empty() {
                    return Err(field_error(format!("steps[{i}] (stairs): turning flight crosses hollow_box exterior wall; {}",
                        diagnose(interior((lo, hi)), flight.start, flight.facing, rise))));
                }
                let last = if flight.clear { rise } else { rise - 1 };
                let span = match (dx, dz) {
                    (1, 0) => hi[0]-1-x, (-1, 0) => x-lo[0]-1,
                    (0, 1) => hi[2]-1-z, _ => z-lo[2]-1,
                };
                return Err(field_error(format!(
                    "steps[{i}] (stairs): interior flight crosses hollow_box exterior wall; interior x={}..={}, z={}..={} permits {span} forward cells from ({x},{z}), but rise={rise} requires {last} (including exit landing when clear_headroom=true); entry headroom also requires one interior cell behind the first tread when clear_headroom=true. Move the entry inward if needed. Use connected shorter stairs flights with an interior landing (L-shaped or switchback) rather than crossing the exterior wall: set style:auto, with the hollow_box step before this one",
                    lo[0]+1, hi[0]-1, lo[2]+1, hi[2]-1
                )));
            }
        }
        self.dry_run.validate()
    }
}

/// Horizontal air cells inside a shell's walls; y is left as the outer bounds.
fn interior((lo, hi): Box3) -> Box3 { ([lo[0]+1, lo[1], lo[2]+1], [hi[0]-1, hi[1], hi[2]-1]) }
fn inside((lo, hi): Box3, p: [i64; 3]) -> bool { [0, 2].iter().all(|&a| lo[a] <= p[a] && p[a] <= hi[a]) }
fn offset(p: [i64; 3], d: Dir, n: i64, up: i64) -> [i64; 3] { [p[0] + d.0*n, p[1] + up, p[2] + d.1*n] }
fn right_of((dx, dz): Dir) -> Dir { (-dz, dx) }
fn name_of(d: Dir) -> &'static str {
    match d { (0, -1) => "north", (0, 1) => "south", (1, 0) => "east", _ => "west" }
}
/// Interior cells beyond `p` in direction `d`.
fn reach((lo, hi): Box3, p: [i64; 3], d: Dir) -> i64 {
    match d { (1, 0) => hi[0]-p[0], (-1, 0) => p[0]-lo[0], (0, 1) => hi[2]-p[2], _ => p[2]-lo[2] }
}
fn diagnose(room: Box3, p: [i64; 3], f: Dir, rise: i64) -> String {
    let (lo, hi) = room;
    let r = right_of(f);
    format!("interior x={}..={}, z={}..={} from ({},{}) facing {} has {} cells behind, {} forward, {} left, {} right; rise={rise} needs 1 behind (entry) and one of: straight {rise} forward; l_turn rise_1 forward, then rise_2+1 toward the turn; switchback rise_1 forward, 1 toward the turn, then rise_2+1 back from the landing (rise_1+rise_2=rise; turning needs both interior spans >= 4)",
        lo[0], hi[0], lo[2], hi[2], p[0], p[2], name_of(f),
        reach(room, p, (-f.0, -f.1)), reach(room, p, f), reach(room, p, (-r.0, -r.1)), reach(room, p, r))
}

#[derive(Clone, Copy, PartialEq)]
enum Style { Straight, LTurn, Switchback }

struct Tread { p: [i64; 3], facing: Dir, top: bool }
/// `exit` is at floor level: the top tread's y.
struct Route { entry: [i64; 3], lower: Vec<Tread>, landings: Vec<[i64; 3]>, upper: Vec<Tread>, exit: [i64; 3] }

impl Route {
    fn new(start: [i64; 3], facing: Dir, turn: Dir, rise: i64, style: Style, rise_1: i64) -> Self {
        let flight = |from: [i64; 3], d: Dir, n: i64| (0..n)
            .map(|i| Tread { p: offset(from, d, i, i), facing: d, top: i == n-1 }).collect::<Vec<_>>();
        let entry = offset(start, facing, -1, 0);
        if style == Style::Straight {
            let exit = offset(start, facing, rise, rise-1);
            return Self { entry, lower: flight(start, facing, rise), landings: vec![], upper: vec![], exit };
        }
        let lower = flight(start, facing, rise_1);
        // The landing is flush with the lower flight's top tread.
        let landing = offset(start, facing, rise_1, rise_1-1);
        let (landings, from, d) = if style == Style::LTurn {
            (vec![landing], offset(landing, turn, 1, 1), turn)
        } else {
            let back = (-facing.0, -facing.1);
            let across = offset(landing, turn, 1, 0);
            (vec![landing, across], offset(across, back, 1, 1), back)
        };
        let n = rise - rise_1;
        Self { entry, lower, landings, upper: flight(from, d, n), exit: offset(from, d, n, n-1) }
    }

    fn fits(&self, room: Box3, clearing: bool) -> bool {
        self.lower.iter().chain(&self.upper).map(|t| t.p).chain(self.landings.iter().copied())
            .chain([self.entry, self.exit].into_iter().filter(|_| clearing))
            .all(|p| inside(room, p))
    }

    /// Every clear precedes every placement, so clearing never removes a tread or landing.
    fn ops(&self, block: &Value, landing_block: &Value, clearing: bool) -> Result<Ops, ValidationError> {
        let mut ops = Vec::new();
        if clearing {
            let mut air = |p: [i64; 3], from: i64, to: i64, floor: i64|
                clear(&mut ops, [p[0], p[1]+from, p[2]], [p[0], p[1]+to, p[2]], p[1]+floor, true, 256);
            air(self.entry, 0, 2, -1)?;
            for t in &self.lower { air(t.p, 0, if t.top {2} else {3}, -1)?; }
            for &p in &self.landings { air(p, 1, 3, 0)?; }
            for t in &self.upper { air(t.p, 0, if t.top {2} else {3}, -1)?; }
            // The exit stands on the upper floor and needs two clear blocks (#1213).
            air(self.exit, 1, 2, 0)?;
        }
        let tread = |ops: &mut Ops, t: &Tread| -> Result<(), ValidationError> {
            point(t.p)?;
            ops.push(("mc.place", json!({"x":t.p[0],"y":t.p[1],"z":t.p[2],"block":block,
                "state":format!("[facing={}]", name_of(t.facing))})));
            Ok(())
        };
        for t in &self.lower { tread(&mut ops, t)?; }
        for &p in &self.landings {
            point(p)?;
            ops.push(("mc.place", json!({"x":p[0],"y":p[1],"z":p[2],"block":landing_block})));
        }
        for t in &self.upper { tread(&mut ops, t)?; }
        Ok(ops)
    }
}

struct Flight { start: [i64; 3], facing: Dir, rise: i64, clear: bool, route: Route }

fn compile(m: &Map<String, Value>, builds: &[Value], shells: &[Box3]) -> Result<(Ops, Flight), ValidationError> {
    fields(m, &["x","y","z","facing","rise","block","clear_headroom","style","turn","landing_block","room_bounds","ref"])?;
    let start = origin(m)?;
    let rise = integer(m, "rise", 1, 12)?;
    if !placeable(m.get("block")) || !m["block"].as_str().unwrap().ends_with("_stairs") { return Err(bad().into()); }
    let facing: Dir = match m.get("facing").and_then(Value::as_str) {
        Some("north") => (0,-1), Some("south") => (0,1), Some("east") => (1,0), Some("west") => (-1,0),
        _ => return Err(bad().into()),
    };
    let clearing = flag(m, "clear_headroom", true)?;
    let styles: &[Style] = match m.get("style").map(Value::as_str) {
        None | Some(Some("straight")) => &[Style::Straight],
        Some(Some("l_turn")) => &[Style::LTurn],
        Some(Some("switchback")) => &[Style::Switchback],
        Some(Some("auto")) => &[Style::Straight, Style::LTurn, Style::Switchback],
        _ => return Err(field_error("stairs style must be straight, l_turn, switchback or auto".into())),
    };
    let turn = match m.get("turn").map(Value::as_str) {
        None => None,
        Some(Some("left")) => Some({ let r = right_of(facing); (-r.0, -r.1) }),
        Some(Some("right")) => Some(right_of(facing)),
        _ => return Err(field_error("stairs turn must be left or right".into())),
    };
    let landing = m.get("landing_block").cloned().unwrap_or_else(|| json!("minecraft:oak_planks"));
    // Syntax alone admits fluids and decorations. A raised landing must have
    // a full supporting surface and must not fall when there is air below it.
    let supporting = landing.as_str().and_then(|id| crate::knowledge::vanilla().blocks.get(id))
        .is_some_and(|facts| facts.full && facts.support && !facts.gravity);
    if !supporting { return Err(field_error("stairs landing_block must be a known full supporting non-falling Minecraft block (for example minecraft:oak_planks)".into())); }

    // Named or explicit room (walls included, as for furnish_wall) and enclosing plan shells.
    let explicit = if m.contains_key("room_bounds") || m.contains_key("ref") {
        Some(bounds_arg(m, "room_bounds", builds).map_err(|_| field_error(
            "stairs takes one of room_bounds {min,max} or ref naming a remembered build or an earlier hollow_box part_id".into()))?)
    } else { None };
    let room = explicit.into_iter().chain(shells.iter().copied().filter(|s| overlaps_flight(*s, start, rise)))
        .map(interior)
        .reduce(|a, b| (std::array::from_fn(|i| a.0[i].max(b.0[i])), std::array::from_fn(|i| a.1[i].min(b.1[i]))));
    // Without a turn, take the wider side of the room.
    let turn = turn.unwrap_or_else(|| {
        let right = right_of(facing);
        let left = (-right.0, -right.1);
        match room { Some(room) if reach(room, start, left) > reach(room, start, right) => left, _ => right }
    });
    // Most balanced split first.
    let mid = (rise + 1) / 2;
    let splits = (0..rise).flat_map(|d| [mid - d, mid + d]).filter(|n| (1..rise).contains(n));
    let route = match room {
        // Nothing encloses the flight: auto stays straight, an explicit turn is built balanced.
        None => (styles[0] == Style::Straight || rise >= 2)
            .then(|| Route::new(start, facing, turn, rise, styles[0], mid)),
        Some(room) => {
            let roomy = [0, 2].iter().all(|&a| room.1[a] - room.0[a] + 1 >= 4);
            styles.iter().find_map(|&style| if style == Style::Straight {
                let route = Route::new(start, facing, turn, rise, style, rise);
                // A shell-only straight flight is judged with all shells after compiling.
                let deferred = explicit.is_none() && styles.len() == 1;
                (deferred || route.fits(room, clearing)).then_some(route)
            } else if roomy {
                splits.clone().map(|n| Route::new(start, facing, turn, rise, style, n)).find(|r| r.fits(room, clearing))
            } else { None })
        }
    };
    let Some(route) = route else {
        return Err(field_error(match room {
            Some(room) => format!("stairs do not fit: {}", diagnose(room, start, facing, rise)),
            None => format!("turning stairs need rise >= 2 (got {rise})"),
        }));
    };
    let ops = route.ops(&m["block"], &landing, clearing)?;
    Ok((ops, Flight { start, facing, rise, clear: clearing, route }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Step;
    #[test]
    fn rejection_explains_span_and_connected_flight_remedy() {
        let steps = json!([
            {"skill":"hollow_box","args_json":{"x":-35,"y":104,"z":-10,
                "width":9,"depth":9,"height":9,"wall":"minecraft:glass"}},
            {"skill":"stairs","args_json":{"x":-32,"y":105,"z":-8,
                "facing":"east","rise":8,"block":"minecraft:oak_stairs"}},
        ]);
        let plan = Step { skill: "build_plan".into(), args_json: json!({"steps":steps}).to_string() };
        let error = crate::geometry::validate_skill_with_memory(&plan, &[]).unwrap_err().to_string();
        for detail in ["steps[1] (stairs)", "x=-34..=-28", "z=-9..=-3", "4 forward cells",
            "exit landing", "connected shorter stairs flights", "L-shaped or switchback"] {
            assert!(error.contains(detail), "missing {detail}: {error}");
        }
    }
}
