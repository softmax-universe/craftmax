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
pub async fn run(
    fabric: &Fabric,
    telemetry: &Shared,
    events: &tokio::sync::broadcast::Sender<Value>,
    job: &str,
    task: &str,
    part: Option<&str>,
    expected: Value,
) -> Result<Value, String> {
    let (scope, mut plan) = {
        let t = telemetry.lock().map_err(|_| "inspection poisoned")?;
        if !fenced(&t, &expected) {
            return Err("restore fenced".into());
        }
        let scope = scope(&t, &t.selected);
        let plan = t.undo.plan(&scope, job, task, part);
        (scope, plan)
    };
    plan.sort_by_key(|r| std::cmp::Reverse(r["pos"]["y"].as_i64().unwrap_or(0)));
    let total = plan.len();
    let mut restored = 0;
    let mut skipped = 0;
    let mut receipts = Vec::new();
    for row in plan {
        if row["conflict"] == true || row["attempted"] == true {
            skipped += 1;
            continue;
        }
        let Some((method, a)) = args(&row) else {
            skipped += 1;
            continue;
        };
        {
            let t = telemetry.lock().map_err(|_| "inspection poisoned")?;
            if !fenced(&t, &expected) {
                return Err("restore fenced".into());
            }
        }
        let p = &row["pos"];
        let moved=fabric.call("mc.goto".into(),json!({"body":scope["body"],
            "args":{"x":p["x"],"y":p["y"].as_i64().unwrap_or(0).saturating_add(2).min(319),"z":p["z"],"r":1},
            "deadline_s":15,"_restore_fence":expected})).await?;
        if !done(&moved) {
            receipts.push(moved);
            break;
        }
        {
            let mut t = telemetry.lock().map_err(|_| "inspection poisoned")?;
            if !fenced(&t, &expected) {
                return Err("restore fenced".into());
            }
            t.undo.attempt(&scope, &row);
            t.publish_undo(events);
        }
        let receipt = fabric
            .call(
                method.into(),
                json!({"body":scope["body"],"args":a,"deadline_s":10,"_restore_fence":expected}),
            )
            .await?;
        let change = inner(&receipt)["evidence"]["changed"]
            .as_array()
            .and_then(|rs| {
                rs.iter()
                    .find(|r| r["pos"] == row["pos"] && r["to"] == row["prior_block"])
            });
        let ok = done(&receipt) && change.is_some();
        {
            let mut t = telemetry.lock().map_err(|_| "inspection poisoned")?;
            if ok && crate::creative_undo::scope(&t, &t.selected) == scope {
                let _ = events.send(t.retain(
                    "build-plan",
                    json!({
                        "source":"adapter","restore":change,"job":job,"task":task,"part":part
                    }),
                ));
            }
            if !fenced(&t, &expected) {
                return Err("restore fenced".into());
            }
        }
        let result = inner(&receipt);
        let stale = (result["status"] == "rejected" && result["code"] == "target_changed")
            || (result["code"] == "interrupted" && result["note"] == "target_changed");
        receipts.push(receipt);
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
        json!({"source":"adapter","total":total,"restored":restored,"skipped":skipped,"complete":restored+skipped==total,"receipts":receipts,"fence":expected}),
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
