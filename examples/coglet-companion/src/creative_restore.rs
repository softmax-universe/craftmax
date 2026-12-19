//! Creative-only native rollback. All effects use the existing Fabric Connector.
use crate::creative_undo::{fenced, scope};
use crate::{fabric::Fabric, telemetry::Shared};
use serde_json::{Value, json};
fn inner(v: &Value) -> &Value {
    v.pointer("/result/result")
        .or_else(|| v.get("result"))
        .unwrap_or(v)
}
fn done(v: &Value) -> bool {
    inner(v)["status"] == "done"
}
fn args(row: &Value) -> Option<(&'static str, Value)> {
    let block = row["prior_block"].as_str()?;
    if block == "unknown" {
        return None;
    }
    let mut a = row["pos"].clone();
    a["expectedBlock"] = json!(row["expected_block"].as_str()?);
    if matches!(
        block,
        "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
    ) {
        Some(("mc.dig", a))
    } else {
        a["block"] = json!(block);
        Some(("mc.place", a))
    }
}
pub enum Auth<'a> {
    FlightDeck {
        expected: Value,
        paused: &'a std::sync::atomic::AtomicBool,
        events: &'a tokio::sync::broadcast::Sender<Value>,
    },
    Product {
        action_id: Value,
        paused: &'a std::sync::atomic::AtomicBool,
        body: Value,
        events: Option<&'a tokio::sync::broadcast::Sender<Value>>,
    },
}
impl Auth<'_> {
    fn events(&self) -> Option<&tokio::sync::broadcast::Sender<Value>> {
        match self {
            Self::FlightDeck { events, .. } => Some(events),
            Self::Product { events, .. } => *events,
        }
    }
    fn scope_locked(&self, t: &crate::telemetry::Telemetry) -> Result<Value, String> {
        let body = match self {
            Self::FlightDeck {
                expected, paused, ..
            } => {
                if !paused.load(std::sync::atomic::Ordering::SeqCst) || !fenced(t, expected) {
                    return Err("restore fenced".into());
                }
                &t.selected
            }
            Self::Product {
                action_id,
                paused,
                body,
                ..
            } => {
                if crate::product_loop::program::authorized_body_locked(t, paused, action_id, None)
                    .as_ref()
                    != Some(body)
                    || !crate::creative_undo::creative(t, body)
                {
                    return Err("restore fenced".into());
                }
                body
            }
        };
        Ok(scope(t, body))
    }

    // Keep authorization and the corresponding ledger or event update under one lock.
    fn authorized<'a>(
        &self,
        telemetry: &'a Shared,
        scope: &Value,
    ) -> Option<std::sync::MutexGuard<'a, crate::telemetry::Telemetry>> {
        let t = telemetry.lock().ok()?;
        (self.scope_locked(&t).ok()? == *scope).then_some(t)
    }
    fn params(&self, mut params: Value) -> Value {
        match self {
            Self::FlightDeck { expected, .. } => params["_restore_fence"] = expected.clone(),
            Self::Product { action_id, .. } => {
                params["_product_action"] = action_id.clone();
                params["_no_undo_capture"] = json!(true);
            }
        }
        params
    }
    fn fence(&self) -> Value {
        match self {
            Self::FlightDeck { expected, .. } => expected.clone(),
            Self::Product { .. } => Value::Null,
        }
    }
}
pub async fn run(
    fabric: &Fabric,
    telemetry: &Shared,
    job: &str,
    task: &str,
    part: Option<&str>,
    auth: Auth<'_>,
) -> Result<Value, String> {
    let (scope, mut plan) = {
        let t = telemetry.lock().map_err(|_| "inspection poisoned")?;
        let scope = auth.scope_locked(&t)?;
        let plan = t.undo.plan(&scope, job, task, part);
        (scope, plan)
    };
    plan.sort_by_key(|r| std::cmp::Reverse(r["pos"]["y"].as_i64().unwrap_or(0)));
    let total = plan.len();
    let mut restored = 0;
    let mut skipped = 0;
    let mut receipts = Vec::new();
    let mut confirmed = Vec::new();
    for row in plan {
        if row["conflict"] == true || row["attempted"] == true {
            skipped += 1;
            continue;
        }
        let Some((method, a)) = args(&row) else {
            skipped += 1;
            continue;
        };
        if auth.authorized(telemetry, &scope).is_none() {
            if matches!(auth, Auth::FlightDeck { .. }) {
                return Err("restore fenced".into());
            }
            break;
        }
        let p = &row["pos"];
        let moved = match fabric.call("mc.goto".into(), auth.params(json!({"body":scope["body"],
            "args":{"x":p["x"],"y":p["y"].as_i64().unwrap_or(0).saturating_add(2).min(319),"z":p["z"],"r":1},
            "deadline_s":15}))).await {
            Ok(receipt) => receipt,
            Err(_) if matches!(auth, Auth::Product { .. }) => break,
            Err(error) => return Err(error),
        };
        if !done(&moved) {
            receipts.push(moved);
            break;
        }
        {
            let Some(mut t) = auth.authorized(telemetry, &scope) else {
                if matches!(auth, Auth::FlightDeck { .. }) {
                    return Err("restore fenced".into());
                }
                break;
            };
            t.undo.attempt(&scope, &row);
            if let Some(events) = auth.events() {
                t.publish_undo(events);
            }
        }
        let receipt = match fabric
            .call(
                method.into(),
                auth.params(json!({"body":scope["body"],"args":a,"deadline_s":10})),
            )
            .await
        {
            Ok(receipt) => receipt,
            Err(_) if matches!(auth, Auth::Product { .. }) => break,
            Err(error) => return Err(error),
        };
        let change = inner(&receipt)["evidence"]["changed"]
            .as_array()
            .and_then(|rs| {
                rs.iter()
                    .find(|r| r["pos"] == row["pos"] && r["to"] == row["prior_block"])
            });
        let ok = done(&receipt) && change.is_some();
        if ok {
            confirmed.push(change.unwrap().clone());
        }
        // Preserve confirmed evidence even when authority changes after a write.
        let still_authorized = auth.authorized(telemetry, &scope).is_some_and(|mut t| {
            if let (true, Some(events)) = (ok, auth.events()) {
                let _ = events.send(t.retain(
                    "build-plan",
                    json!({"source":"adapter","restore":change,"job":job,"task":task,"part":part}),
                ));
            }
            true
        });
        let result = inner(&receipt);
        let stale = (result["status"] == "rejected" && result["code"] == "target_changed")
            || (result["code"] == "interrupted" && result["note"] == "target_changed");
        receipts.push(receipt);
        if !still_authorized {
            if matches!(auth, Auth::FlightDeck { .. }) {
                return Err("restore fenced".into());
            }
            break;
        }
        if stale {
            skipped += 1;
            continue;
        }
        if !ok {
            break;
        }
        restored += 1;
    }
    Ok(
        json!({"source":"adapter","total":total,"restored":restored,"skipped":skipped,"complete":restored+skipped==total,"receipts":receipts,"changed":confirmed,"fence":auth.fence()}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unknown_is_never_air_and_actuators_are_native() {
        for prior in [Value::Null, json!("unknown")] {
            assert!(args(&json!({"prior_block":prior})).is_none());
        }
        for (prior, expected, method) in [
            ("minecraft:air", "minecraft:stone", "mc.dig"),
            ("minecraft:stone", "minecraft:air", "mc.place"),
        ] {
            let mut row = json!({"pos":{"x":1,"y":2,"z":3},"prior_block":prior});
            assert!(args(&row).is_none());
            row["expected_block"] = json!(expected);
            let (op, params) = args(&row).unwrap();
            assert_eq!(op, method);
            assert_eq!(params["expectedBlock"], expected);
            if op == "mc.place" {
                assert_eq!(params["block"], prior);
            }
        }
    }
}
