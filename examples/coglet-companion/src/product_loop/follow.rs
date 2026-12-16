//! Minecraft owner-follow Actor: receipt-confirmed short adapter legs only.
use super::*;

pub(super) async fn run(
    action: &Value,
    program: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    let outcome = |status: &str| json!({"source":"actor","result":{"status":status}});
    let Some(dist) = program["params"]["dist"]
        .as_u64()
        .filter(|d| (2..=8).contains(d))
    else {
        return outcome("rejected");
    };
    let Some(fabric) = fabric else {
        return outcome("uncertain");
    };
    let intent = match telemetry.lock() {
        Ok(t) => t.product["active"]["intent"].clone(),
        Err(_) => return outcome("uncertain"),
    };
    loop {
        // Recheck the original flight and owner binding before every new leg.
        // A receipt finishes a leg, never grants authority to renew after Stop.
        let body = match telemetry.lock() {
            Ok(t)
                if !paused.load(Ordering::SeqCst)
                    && t.action_authorized(&action["id"])
                    && t.product["active"]["flight"]["superseded"] != true
                    && t.product["active"]["intent"] == intent =>
            {
                t.binding["body"].clone()
            }
            _ => return outcome("cancelled"),
        };
        let result = fabric
            .call(
                "mc.follow".into(),
                json!({"body":body,
            "args":{"dist":dist,"seconds":5},"deadline_s":10,
            "_product_action":action["id"],"_follow_intent":intent}),
            )
            .await;
        let receipt = match result {
            Ok(v) => v,
            Err(_) => return outcome("uncertain"),
        };
        // Both wire envelope variants are used by supported adapters.
        let status = receipt
            .pointer("/result/result/status")
            .or_else(|| receipt.pointer("/result/status"))
            .and_then(Value::as_str);
        match status {
            Some("done") => (),
            Some(
                s @ ("rejected" | "cancelled" | "failed" | "stuck" | "timed_out" | "error"
                | "timeout" | "needs_help"),
            ) => return outcome(s),
            _ => return outcome("uncertain"),
        }
    }
}
