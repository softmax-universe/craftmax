//! Bounded Minecraft goal history: receipt geometry and retry continuity, not dispatch authority.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const MAX_GOALS: usize = 12;
#[path = "built_parts.rs"]
mod built_parts;
pub use built_parts::{BuiltPart, MAX_PARTS, MAX_PARTS_BYTES};
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GoalStatus { Active, Completed, Stalled, Superseded, Modified, Cancelled, Suspended }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GoalRecord {
    pub id: String,
    #[serde(default)] pub uid: u64,
    pub intent: String,
    pub status: GoalStatus,
    pub attempts: u32,
    pub failed_attempts: u32,
    pub placed_cells: u64,
    pub target_pos: Option<[i64; 3]>,
    pub floor_y: Option<i64>,
    pub bounds: Option<[i64; 6]>,
    #[serde(default, deserialize_with = "built_parts::deserialize")]
    pub parts: Vec<BuiltPart>,
    pub stall_reason: Option<String>,
    pub superseded_by: Option<String>,
    pub modified_from: Option<String>,
}
fn clip(s: &str) -> String { s.chars().take(200).collect() }
fn target(snapshot: Option<&Value>) -> Option<[i64; 3]> {
    let gaze = &snapshot?["looking_at"];
    let pos = gaze.get("pos").unwrap_or(gaze);
    Some([pos["x"].as_i64()?, pos["y"].as_i64()?, pos["z"].as_i64()?])
}
fn push(goals: &mut Vec<GoalRecord>, goal: GoalRecord) {
    goals.push(goal);
    while goals.len() > MAX_GOALS {
        let index = goals.iter().position(|g| !matches!(g.status, GoalStatus::Active | GoalStatus::Modified | GoalStatus::Suspended)).unwrap_or(0);
        goals.remove(index);
    }
}
pub fn open_goal(goals: &mut Vec<GoalRecord>, id: &str, intent: &str, snapshot: Option<&Value>, carry_from_prior: bool) { open_goal_with_uid(goals, id, intent, snapshot, carry_from_prior, 0) }
pub fn open_goal_with_uid(goals: &mut Vec<GoalRecord>, id: &str, intent: &str, snapshot: Option<&Value>, carry_from_prior: bool, uid: u64) {
    let prior = carry_from_prior.then(|| goals.iter().rev().find(|g| g.status != GoalStatus::Superseded).cloned()).flatten();
    for g in goals.iter_mut().filter(|g| matches!(g.status, GoalStatus::Active | GoalStatus::Modified)) {
        g.status = GoalStatus::Superseded;
        g.superseded_by = Some(id.into());
    }
    push(goals, GoalRecord { id: id.into(), uid, intent: clip(intent), status: GoalStatus::Active,
        attempts: 0, failed_attempts: 0, placed_cells: prior.as_ref().map_or(0, |g| g.placed_cells),
        target_pos: target(snapshot).or_else(|| prior.as_ref().and_then(|g| g.target_pos)),
        floor_y: prior.as_ref().and_then(|g| g.floor_y), bounds: prior.as_ref().and_then(|g| g.bounds),
        parts: prior.as_ref().map_or_else(Vec::new, |g| g.parts.clone()),
        stall_reason: None, superseded_by: None, modified_from: None });
}
/// Rehydrate pre-ledger checkpoints before their next receipt or steering event.
/// Replay only stored receipts, once; never count the in-flight action prematurely.
pub fn migrate(goals: &mut Vec<GoalRecord>, id: &str, intent: &str, snapshot: Option<&Value>, receipts: &[String]) {
    if current_status(goals, id).is_some() { return; }
    open_goal(goals, id, intent, snapshot, false);
    for raw in receipts {
        let Ok(row) = serde_json::from_str::<Value>(raw) else { continue; };
        record_receipt(goals, id, row["op"].as_str().unwrap_or(""), row["args_json"].as_str().unwrap_or(""),
            row["superseded"] == true, crate::receipts::receipt_complete(&row), &row["outcome"]);
    }
}
pub fn modify_goal(goals: &mut [GoalRecord], id: &str, new_intent: &str, snapshot: Option<&Value>) { modify_goal_by_uid(goals, id, new_intent, snapshot, 0) }
pub fn modify_goal_by_uid(goals: &mut [GoalRecord], id: &str, new_intent: &str, snapshot: Option<&Value>, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) {
        if matches!(g.status, GoalStatus::Active | GoalStatus::Modified | GoalStatus::Stalled | GoalStatus::Completed) {
            g.modified_from = Some(g.intent.clone());
            g.intent = clip(new_intent);
            g.status = GoalStatus::Modified;
            g.failed_attempts = 0;
            g.stall_reason = None;
            g.target_pos = target(snapshot).or(g.target_pos);
        }
    }
}
pub fn supersede_active(goals: &mut Vec<GoalRecord>, id: &str, new_intent: &str, snapshot: Option<&Value>) { supersede_active_with_uid(goals, id, new_intent, snapshot, 0) }
pub fn supersede_active_with_uid(goals: &mut Vec<GoalRecord>, id: &str, new_intent: &str, snapshot: Option<&Value>, uid: u64) {
    for g in goals.iter_mut().filter(|g| (uid == 0 || g.uid == uid) && g.id == id && matches!(g.status, GoalStatus::Active | GoalStatus::Modified | GoalStatus::Stalled)) {
        g.status = GoalStatus::Superseded;
        g.superseded_by = Some(id.into());
    }
    open_goal_with_uid(goals, id, new_intent, snapshot, false, uid);
}
fn extract_box(args: &Value) -> Option<[i64; 6]> {
    let coords: Option<Vec<i64>> = ["x", "y", "z", "x2", "y2", "z2"].iter().map(|k| args[k].as_i64()).collect();
    coords.map(|c| [c[0].min(c[3]), c[1].min(c[4]), c[2].min(c[5]), c[0].max(c[3]), c[1].max(c[4]), c[2].max(c[5])])
}
fn union_box(a: [i64; 6], b: [i64; 6]) -> [i64; 6] {
    [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2]), a[3].max(b[3]), a[4].max(b[4]), a[5].max(b[5])]
}
fn geometry(g: &mut GoalRecord, args: &Value) {
    if let Some(y) = args["floor_y"].as_i64() { g.floor_y = Some(y); }
    if let Some(b) = extract_box(args) { g.bounds = Some(b); }
}
pub fn record_receipt(goals: &mut [GoalRecord], id: &str, op: &str, args_json: &str, superseded: bool, receipt_ok: bool, receipt: &Value) { record_receipt_by_uid(goals, id, op, args_json, superseded, receipt_ok, receipt, 0) }
pub fn record_receipt_by_uid(goals: &mut [GoalRecord], id: &str, op: &str, args_json: &str, superseded: bool, receipt_ok: bool, receipt: &Value, uid: u64) {
    if superseded { return; }
    let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) else { return; };
    let args: Value = serde_json::from_str(args_json).unwrap_or(Value::Null);
    let evidence = &receipt["result"]["evidence"];
    let nonzero = |v: &Value| v.as_u64().filter(|&n| n > 0);
    let cells = nonzero(&evidence["completed_cells"])
        .or_else(|| nonzero(&evidence["removed_cells"]))
        .or_else(|| nonzero(&evidence["completed"]))
        .or_else(|| evidence["changed"].as_array().map(|a| a.len() as u64).filter(|&n| n > 0))
        .or_else(|| nonzero(&receipt["result"]["completed_cells"]))
        .or_else(|| nonzero(&receipt["result"]["removed_cells"]))
        .or_else(|| nonzero(&receipt["result"]["completed"]))
        .unwrap_or(0);
    if op == "actor.assign_program" {
        g.attempts = g.attempts.saturating_add(1);
        g.failed_attempts = if receipt_ok || cells > 0 { 0 } else { g.failed_attempts.saturating_add(1) };
        match args["program"].as_str() {
            Some("level_area" | "clear_area") => geometry(g, &args["params"]),
            Some("build_plan") => {
                if receipt_ok { built_parts::record(&mut g.parts, &args["params"]["steps"]); }
                let mut fill_union: Option<[i64; 6]> = None;
                let mut clear_union: Option<[i64; 6]> = None;
                for step in args["params"]["steps"].as_array().into_iter().flatten() {
                    let step_args = &step["args"];
                    match step["op"].as_str() {
                        Some("mc.fill_area") => {
                            if let Some(y) = step_args["floor_y"].as_i64() { g.floor_y = Some(y); }
                            if let Some(b) = extract_box(step_args) {
                                fill_union = Some(fill_union.map_or(b, |u| union_box(u, b)));
                            }
                        }
                        Some("mc.clear_area") => {
                            if let Some(y) = step_args["floor_y"].as_i64() {
                                if g.floor_y.is_none() || fill_union.is_none() { g.floor_y = Some(y); }
                            }
                            if let Some(b) = extract_box(step_args) {
                                clear_union = Some(clear_union.map_or(b, |u| union_box(u, b)));
                            }
                        }
                        _ => {}
                    }
                }
                if let Some(b) = fill_union {
                    if g.floor_y.is_none() { g.floor_y = Some(b[1] - 1); }
                    g.bounds = Some(g.bounds.map_or(b, |u| union_box(u, b)));
                } else if let Some(b) = clear_union {
                    if g.floor_y.is_none() { g.floor_y = Some(b[1] - 1); }
                    if g.bounds.is_none() { g.bounds = Some(b); }
                }
            }
            _ => {},
        }
    } else if matches!(op, "mc.clear_area" | "mc.fill_area") { geometry(g, &args); }
    g.placed_cells = g.placed_cells.saturating_add(cells);
}
pub fn should_stall(goals: &[GoalRecord], id: &str) -> Option<String> { should_stall_by_uid(goals, id, 0) }
pub fn should_stall_by_uid(goals: &[GoalRecord], id: &str, uid: u64) -> Option<String> {
    let g = goals.iter().rev().find(|g| matches_uid(g, id, uid))?;
    (g.failed_attempts >= 3).then(|| format!("I paused after {} consecutive unsuccessful program attempts. Progress is saved; please adjust the goal or ask me to continue.", g.failed_attempts))
}
pub fn mark_completed(goals: &mut [GoalRecord], id: &str) { mark_completed_by_uid(goals, id, 0) }
pub fn mark_completed_by_uid(goals: &mut [GoalRecord], id: &str, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) {
        if matches!(g.status, GoalStatus::Active | GoalStatus::Modified) { g.status = GoalStatus::Completed; }
    }
}
pub fn mark_stalled(goals: &mut [GoalRecord], id: &str, reason: &str) { mark_stalled_by_uid(goals, id, reason, 0) }
pub fn mark_stalled_by_uid(goals: &mut [GoalRecord], id: &str, reason: &str, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) {
        g.status = GoalStatus::Stalled;
        g.stall_reason = Some(reason.chars().take(240).collect());
    }
}
pub fn mark_cancelled(goals: &mut [GoalRecord], id: &str) { mark_cancelled_by_uid(goals, id, 0) }
pub fn mark_cancelled_by_uid(goals: &mut [GoalRecord], id: &str, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) { g.status = GoalStatus::Cancelled; }
}
pub fn current_status(goals: &[GoalRecord], id: &str) -> Option<GoalStatus> { current_status_by_uid(goals, id, 0) }
pub fn current_status_by_uid(goals: &[GoalRecord], id: &str, uid: u64) -> Option<GoalStatus> {
    goals.iter().rev().find(|g| matches_uid(g, id, uid)).map(|g| g.status)
}
pub fn prompt_ledger(goals: &[GoalRecord]) -> Value {
    let active: Vec<_> = goals.iter().filter(|g| matches!(g.status, GoalStatus::Active | GoalStatus::Modified)).collect();
    let history: Vec<_> = goals.iter().rev().filter(|g| !matches!(g.status, GoalStatus::Active | GoalStatus::Modified)).take(5).collect();
    json!({"active":active, "history":history})
}
// A nonzero UID identifies one incarnation even when correlations are reused.
fn matches_uid(g: &GoalRecord, id: &str, uid: u64) -> bool {
    g.id == id && if uid == 0 { g.status != GoalStatus::Superseded } else { g.uid == uid }
}
pub fn suspend_goal(goals: &mut [GoalRecord], id: &str, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| matches_uid(g, id, uid)) { g.status = GoalStatus::Suspended; }
}
pub fn resume_goal(goals: &mut [GoalRecord], id: &str, uid: u64) {
    if let Some(g) = goals.iter_mut().rev().find(|g| g.id == id && g.status == GoalStatus::Suspended && (uid == 0 || g.uid == uid)) { g.status = GoalStatus::Active; }
}
pub fn cancel_or_supersede_suspended(goals: &mut [GoalRecord], cancelled: bool) {
    for g in goals.iter_mut().filter(|g| g.status == GoalStatus::Suspended) {
        g.status = if cancelled { GoalStatus::Cancelled } else { GoalStatus::Superseded };
    }
}
/// Interrupted work records geometry and partial cells, not a failed attempt.
pub fn record_partial_by_uid(goals: &mut [GoalRecord], id: &str, op: &str, args_json: &str, receipt: &Value, uid: u64) {
    let prior = goals.iter().rposition(|g| matches_uid(g, id, uid));
    if let Some(i) = prior {
        let (attempts, failures) = (goals[i].attempts, goals[i].failed_attempts);
        record_receipt_by_uid(goals, id, op, args_json, false, false, receipt, uid);
        goals[i].attempts = attempts; goals[i].failed_attempts = failures;
    }
}
