//! `/api/habit`: pure habit record/decide/observe ops.
use super::*;

/// Pure habit ops: no model, no body, no Fabric call. A returned action is only a
/// prediction; the caller must dispatch it through the normal gated action path.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum HabitOp {
    Record {
        skill_name: String,
        state_predicates: Vec<coglet_factory::capability::StatePredicate>,
        episode: coglet_factory::capability::FulfilledEpisode,
    },
    Decide {
        request: coglet_factory::capability::HabitRequest,
        state: Value,
        #[serde(default)]
        set_aside: Vec<String>,
    },
    Observe {
        run_id: String,
        observed: Value,
        #[serde(default)]
        set_aside: Vec<String>,
    },
}
pub(super) async fn habit(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(op): Json<HabitOp>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !matches!(op, HabitOp::Record { .. }) && api.paused.load(std::sync::atomic::Ordering::SeqCst)
    {
        return response(Err("paused; resume before executing a habit".into()));
    }
    let result = api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|mut t| {
            let (name, out) = match op {
                HabitOp::Record {
                    skill_name,
                    state_predicates,
                    episode,
                } => {
                    let out = t.habits.record(&skill_name, state_predicates, episode)?;
                    ("record", out)
                }
                HabitOp::Decide {
                    request,
                    state,
                    set_aside,
                } => ("decide", t.habits.decide(&request, &state, &set_aside)?),
                HabitOp::Observe {
                    run_id,
                    observed,
                    set_aside,
                } => ("observe", t.habits.observe(&run_id, &observed, &set_aside)?),
            };
            let mut entry = out.clone();
            entry["op"] = json!(name);
            t.habit_trace(entry)?;
            Ok(out)
        });
    response(result)
}
