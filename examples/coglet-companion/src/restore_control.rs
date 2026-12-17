use super::*;
pub(super) async fn run(
    api: &Api,
    turn: &String,
    job_id: &str,
    task_id: &str,
    part_id: &Option<String>,
) -> Result<Value> {
    async {
        validate_turn(turn)?;
        let fabric = api.fabric.as_ref().ok_or("Fabric is not configured")?;
        let _control = api.control.lock().await;
        let (body, old) = {
            let t = api.telemetry.lock().map_err(|_| "inspection poisoned")?;
            if !crate::creative_undo::creative(&t, &t.selected) {
                return Err("creative capability required".into());
            }
            (
                t.selected.clone(),
                t.state["data"]["owner"]["stop_epoch"].clone(),
            )
        };
        api.paused.store(true, std::sync::atomic::Ordering::SeqCst);
        let receipt = fabric
            .call(
                "mc.stop".into(),
                json!({"body":body,"args":{},"deadline_s":5}),
            )
            .await;
        api.submit(Command::Stop {
            turn: turn.clone(),
            body: body.as_str().map(str::to_owned),
        })
        .await?;
        let receipt = receipt?;
        if receipt
            .pointer("/result/result/status")
            .or_else(|| receipt.pointer("/result/status"))
            != Some(&json!("done"))
        {
            return Err("Unified Stop refused".into());
        }
        let expected = {
            let t = api.telemetry.lock().map_err(|_| "inspection poisoned")?;
            let epoch = &t.state["data"]["owner"]["stop_epoch"];
            if t.selected != body || !epoch.is_string() || *epoch == old {
                return Err("Unified Stop epoch not confirmed".into());
            }
            crate::creative_undo::fence(&t)
        };
        drop(_control);
        crate::creative_restore::run(
            fabric,
            &api.telemetry,
            job_id,
            task_id,
            part_id.as_deref(),
            expected,
        )
        .await
    }
    .await
}
