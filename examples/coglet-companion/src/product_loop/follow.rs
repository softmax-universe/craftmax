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
        let Some(body) =
            super::program::authorized_body(telemetry, paused, &action["id"], Some(&intent))
        else {
            return outcome("cancelled");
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
            Err(ref err) if super::is_superseded_dispatch(err) => {
                return outcome("cancelled");
            }
            Err(_) => return outcome("uncertain"),
        };
        match super::program::receipt_status(&receipt) {
            Some("done") => (),
            Some(
                s @ ("rejected" | "cancelled" | "failed" | "stuck" | "timed_out" | "error"
                | "timeout" | "needs_help"),
            ) => return outcome(s),
            _ => return outcome("uncertain"),
        }
    }
}
