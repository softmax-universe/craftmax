//! Cross-step room containment; remembered aggregate build bounds are not room shells.
use super::*;
use crate::geometry::{ValidationError, field_error};
use crate::Step;

/// Run only after every primitive has compiled, so dimensions/facing are validated.
/// Resolve anchors exactly as compilation does, and inspect all shells regardless of order.
pub(crate) fn validate_plan(steps: &[Step], builds: &[Value]) -> Result<(), ValidationError> {
    let mut shells = Vec::new();
    let mut flights = Vec::new();
    for (i, step) in steps.iter().enumerate() {
        if !matches!(step.skill.as_str(), "hollow_box" | "stairs") { continue; }
        let args: Value = serde_json::from_str(&step.args_json).map_err(|_| bad())?;
        let m = args.as_object().ok_or_else(bad)?;
        let resolved = if m.contains_key("anchor") {
            resolve_origin(&step.skill, m, builds)?
        } else { m.clone() };
        let p = origin(&resolved)?;
        if step.skill == "hollow_box" {
            let hi = [p[0] + integer(&resolved, "width", 3, 32)? - 1,
                p[1] + integer(&resolved, "height", 3, 12)? - 1,
                p[2] + integer(&resolved, "depth", 3, 32)? - 1];
            shells.push((p, hi));
        } else { flights.push((i, p, resolved)); }
    }
    for (i, [x,y,z], m) in flights {
        let rise = integer(&m, "rise", 1, 12)?;
        let (dx, dz) = match m["facing"].as_str() {
            Some("north") => (0,-1), Some("south") => (0,1),
            Some("east") => (1,0), Some("west") => (-1,0),
            _ => return Err(bad().into()),
        };
        let clear = flag(&m, "clear_headroom", true)?;
        let first = if clear { -1 } else { 0 };
        let last = if clear { rise } else { rise - 1 };
        for (lo, hi) in &shells {
            if ![x,y,z].iter().enumerate().all(|(a, n)| lo[a] < *n && *n < hi[a]) { continue; }
            // A cardinal straight flight is monotone: these endpoints bound every tread
            // and, with clearance, the cell behind the entry and the exit landing.
            if [first, last].iter().all(|offset| {
                let (px, pz) = (x + dx*offset, z + dz*offset);
                lo[0] < px && px < hi[0] && lo[2] < pz && pz < hi[2]
            }) { continue; }
            let span = match (dx, dz) {
                (1,0) => hi[0]-1-x, (-1,0) => x-lo[0]-1,
                (0,1) => hi[2]-1-z, _ => z-lo[2]-1,
            };
            return Err(field_error(format!(
                "steps[{i}] (stairs): interior flight crosses hollow_box exterior wall; interior x={}..={}, z={}..={} permits {span} forward cells from ({x},{z}), but rise={rise} requires {last} (including exit landing when clear_headroom=true); entry headroom also requires one interior cell behind the first tread when clear_headroom=true. Move the entry inward if needed. Use connected shorter stairs flights with an interior landing (L-shaped or switchback) rather than crossing the exterior wall",
                lo[0]+1, hi[0]-1, lo[2]+1, hi[2]-1
            )));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejection_explains_span_and_connected_flight_remedy() {
        let steps = vec![
            Step { skill: "hollow_box".into(), args_json: json!({"x":-35,"y":104,"z":-10,
                "width":9,"depth":9,"height":9}).to_string() },
            Step { skill: "stairs".into(), args_json: json!({"x":-32,"y":105,"z":-8,
                "facing":"east","rise":8}).to_string() },
        ];
        let error = validate_plan(&steps, &[]).unwrap_err().to_string();
        for detail in ["steps[1] (stairs)", "x=-34..=-28", "z=-9..=-3", "4 forward cells",
            "exit landing", "connected shorter stairs flights", "L-shaped or switchback"] {
            assert!(error.contains(detail), "missing {detail}: {error}");
        }
    }
}
