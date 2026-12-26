//! Canonical bounded conversation transcript (`State.recent_turns`) with
//! per-turn gaze/owner coordinates and legacy `recent_requests` migration.
use crate::{Job, RECENT_REQUEST_CHARS, RECENT_REQUESTS, clip_chars};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) const MAX_TURNS: usize = 24;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct TurnRecord {
    pub role: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_pos: Option<[i64; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner_pos: Option<[i64; 3]>,
}

fn coord_i64(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| {
        v.as_f64()
            .filter(|f| f.is_finite())
            .map(|f| f.floor() as i64)
    })
}

fn vec3_from(v: Option<&Value>) -> Option<[i64; 3]> {
    let obj = v?;
    let p = obj.get("pos").unwrap_or(obj);
    Some([
        coord_i64(&p["x"])?,
        coord_i64(&p["y"])?,
        coord_i64(&p["z"])?,
    ])
}

pub(crate) fn push_turn(
    turns: &mut Vec<TurnRecord>,
    role: &str,
    text: &str,
    snapshot: Option<&Value>,
) {
    let text = clip_chars(text, RECENT_REQUEST_CHARS);
    if text.trim().is_empty() {
        return;
    }
    let target_pos = snapshot.and_then(|s| vec3_from(s.get("looking_at")));
    let owner_pos = snapshot.and_then(|s| vec3_from(s.get("pos")));
    turns.push(TurnRecord {
        role: role.into(),
        text,
        target_pos,
        owner_pos,
    });
    while turns.len() > MAX_TURNS {
        turns.remove(0);
    }
}

pub(crate) fn prior_user_requests(turns: &[TurnRecord], job: &Job) -> Vec<String> {
    let mut users: Vec<String> = turns
        .iter()
        .filter(|t| t.role == "user")
        .map(|t| t.text.clone())
        .collect();
    if job.steering_text.is_none() && job.steering_turn.is_none() {
        users.pop();
    }
    let start = users.len().saturating_sub(RECENT_REQUESTS);
    users.split_off(start)
}

pub(crate) fn migrate(turns: &mut Vec<TurnRecord>, legacy_requests: &mut Vec<String>) {
    if turns.is_empty() && !legacy_requests.is_empty() {
        for req in legacy_requests.drain(..) {
            push_turn(turns, "user", &req, None);
        }
    } else {
        legacy_requests.clear();
    }
}
