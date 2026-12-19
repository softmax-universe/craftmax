use super::*;
use crate::creative_undo::{eligible, fence, scope};

pub(super) async fn run(
    api: &Api,
    turn: &str,
    job_id: &str,
    task_id: &str,
    part_id: &Option<String>,
) -> Result<Value> {
    validate_turn(turn)?;
    let fabric = api.fabric.as_ref().ok_or("Fabric is not configured")?;
    let control = api.control.lock().await;
    let (body, expected, active) = {
        let mut t = api.telemetry.lock().map_err(|_| "inspection poisoned")?;
        if !eligible(&t) {
            return Err("creative helper owner unavailable".into());
        }
        if !t
            .undo
            .available(&scope(&t, &t.selected), job_id, task_id, part_id.as_deref())
        {
            return Err("no eligible creative undo".into());
        }
        let active = t.product["active"]["correlation"]
            .as_str()
            .unwrap_or(turn)
            .to_owned();
        if t.product["active"]["correlation"].is_string() && t.binding["body"] != t.selected {
            return Err("another helper is active".into());
        }
        api.paused.store(true, std::sync::atomic::Ordering::SeqCst);
        // Retire any previous restore. Normal mc.stop cancels the adapter's
        // generation, while the independent owner stop_epoch must stay fixed.
        t.selection_epoch += 1;
        (t.selected.clone(), fence(&t), active)
    };
    let receipt = fabric
        .call(
            "mc.stop".into(),
            json!({"body":body,"args":{},"deadline_s":5,"_restore_fence":expected}),
        )
        .await;
    api.submit(Command::Stop {
        turn: active,
        body: body.as_str().map(str::to_owned),
    })
    .await?;
    let receipt = receipt?;
    let ack = receipt
        .pointer("/result/result")
        .unwrap_or(&receipt["result"]);
    if ack["status"] != "done" || ack["code"] != "stopped" {
        return Err("Unified Stop refused".into());
    }
    drop(control);
    crate::creative_restore::run(
        fabric,
        &api.telemetry,
        job_id,
        task_id,
        part_id.as_deref(),
        crate::creative_restore::Auth::FlightDeck {
            expected,
            paused: &api.paused,
            events: &api.events,
        },
    )
    .await
}

#[cfg(test)]
#[path = "restore_tests.rs"]
mod tests;
