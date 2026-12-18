//! Minecraft owner-orbit Actor: circular `mc.goto` legs around the live owner.
use super::*;
use program::{authorized_body, receipt_status};
use std::f64::consts::PI;

fn outcome(status: &str, code: &str) -> Value {
    json!({"source":"actor","result":{"status":status,"code":code}})
}
fn cancelled() -> Value {
    outcome("cancelled", "superseded")
}
fn param(
    program: &Value,
    key: &str,
    default: u64,
    range: std::ops::RangeInclusive<u64>,
) -> Option<i64> {
    let value = match &program["params"][key] {
        Value::Null => default,
        v => v.as_u64().filter(|n| range.contains(n))?,
    };
    Some(value as i64)
}
/// Live owner feet cell, floored from whatever numeric form telemetry carries.
fn owner_pos(telemetry: &Shared) -> Option<(i64, i64, i64)> {
    let t = telemetry.lock().ok()?;
    let pos = &t.state["data"]["owner"]["pos"];
    let [x, y, z] = ["x", "y", "z"].map(|k| pos[k].as_f64().filter(|n| n.is_finite()));
    Some((x?.floor() as i64, y?.floor() as i64, z?.floor() as i64))
}
fn flies(telemetry: &Shared) -> bool {
    telemetry.lock().ok().is_some_and(|t| {
        t.bodies
            .as_array()
            .into_iter()
            .flatten()
            .find(|b| b["body"] == t.binding["body"])
            .and_then(|b| b.pointer("/data/capabilities/moves"))
            .is_some_and(|moves| moves == "fly")
    })
}
fn waypoint(center: (i64, i64, i64), radius: i64, height: i64, k: u64) -> Value {
    let theta = k as f64 * PI / 4.0;
    let (dx, dz) = (
        (radius as f64 * theta.cos()).round() as i64,
        (radius as f64 * theta.sin()).round() as i64,
    );
    json!({"x":(center.0 + dx).clamp(-30_000_000,30_000_000),
        "y":(center.1 + height).clamp(-64,319),
        "z":(center.2 + dz).clamp(-30_000_000,30_000_000),"r":1})
}
fn is_cancel(err: &str) -> bool {
    is_superseded_dispatch(err)
        || err.contains("product dispatch fenced")
        || err.contains("cancelled")
}

pub(super) async fn run(
    action: &Value,
    program: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    let (Some(radius), Some(height), Some(laps)) = (
        param(program, "radius", 4, 2..=12),
        param(program, "height_offset", 2, 0..=8),
        param(program, "laps", 3, 1..=10),
    ) else {
        return outcome("rejected", "invalid_params");
    };
    let Some(fabric) = fabric else {
        return outcome("uncertain", "fabric_unavailable");
    };
    // Walking bodies orbit at ground level; a raised target would trigger dig/tower reflexes.
    let height = if flies(telemetry) { height } else { 0 };
    for k in 0..(laps as u64 * 8) {
        // Authority and the live owner position are rechecked before every leg.
        let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
            return cancelled();
        };
        let Some(center) = owner_pos(telemetry) else {
            return outcome("uncertain", "owner_position_unknown");
        };
        let result = fabric
            .call(
                "mc.goto".into(),
                json!({"body":body,"args":waypoint(center, radius, height, k),
                "deadline_s":8,"_product_action":action["id"]}),
            )
            .await;
        match result {
            Ok(receipt)
                if receipt
                    .pointer("/error/message")
                    .and_then(Value::as_str)
                    .is_some_and(is_cancel) =>
            {
                return cancelled();
            }
            Ok(receipt) => match receipt_status(&receipt) {
                Some("done") => (),
                Some("cancelled") => return cancelled(),
                Some(
                    s @ ("rejected" | "failed" | "stuck" | "timed_out" | "error" | "timeout"
                    | "needs_help"),
                ) => return outcome(s, "orbit_leg_failed"),
                _ => return outcome("uncertain", "orbit_leg_unconfirmed"),
            },
            // Loss of transport can also clear authorization. It is not proof
            // that the in-flight movement was cancelled or superseded.
            Err(err) if is_cancel(&err) => return cancelled(),
            Err(_) => return outcome("uncertain", "orbit_leg_unconfirmed"),
        }
    }
    outcome("done", "orbit_complete")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::telemetry::Telemetry;
    use futures_util::{SinkExt, StreamExt};

    #[test]
    fn waypoints_are_circular_and_clamped() {
        let c = (10, 70, -5);
        let got: Vec<_> = (0..8).map(|k| waypoint(c, 4, 2, k)).collect();
        assert_eq!(got[0], json!({"x":14,"y":72,"z":-5,"r":1}));
        assert_eq!(got[2], json!({"x":10,"y":72,"z":-1,"r":1}));
        assert_eq!(got[4], json!({"x":6,"y":72,"z":-5,"r":1}));
        assert_eq!(got[6], json!({"x":10,"y":72,"z":-9,"r":1}));
        assert_eq!(got[0], waypoint(c, 4, 2, 8));
        assert_eq!(
            waypoint((30_000_000, 319, -30_000_000), 12, 8, 1),
            json!({"x":30_000_000,"y":319,"z":-30_000_000 + 8,"r":1})
        );
        assert_eq!(
            waypoint((-30_000_000, -64, 30_000_000), 12, 0, 5),
            json!({"x":-30_000_000,"y":-64,"z":30_000_000 - 8,"r":1})
        );
    }

    /// Scripted adapter: replies per call; `moves_owner` shifts the live owner
    /// x by +100 after each receipt so later legs must follow it.
    async fn exercise(
        moves: &str,
        params: Value,
        replies: Vec<Value>,
        moves_owner: bool,
        cancel_after: Option<usize>,
    ) -> (Value, Vec<Value>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let tmp = tempfile::tempdir().unwrap();
        let t = Telemetry::open(tmp.path()).unwrap();
        let t2 = t.clone();
        let server =
            tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc":"2.0","id":"hello","result":{"session":"s","bodies":[{"body":"h"}]}
            }).to_string().into())).await.unwrap();
                let mut calls = 0usize;
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) =
                    ws.next().await
                {
                    let req: Value = serde_json::from_str(&text).unwrap();
                    calls += 1;
                    tx.send(req.clone()).unwrap();
                    let mut response = replies
                        .get(calls - 1)
                        .or(replies.last())
                        .cloned()
                        .unwrap_or(json!({"result":{"status":"done"}}));
                    if response.is_null() {
                        t2.lock().unwrap().connected = false;
                        ws.close(None).await.unwrap();
                        break;
                    }
                    response["jsonrpc"] = json!("2.0");
                    response["id"] = req["id"].clone();
                    {
                        let mut t = t2.lock().unwrap();
                        if moves_owner {
                            let x = t.state["data"]["owner"]["pos"]["x"].as_f64().unwrap();
                            t.state["data"]["owner"]["pos"]["x"] = json!(x + 100.0);
                        }
                        if cancel_after == Some(calls) {
                            t.product["active"]["flight"]["superseded"] = json!(true);
                        }
                    }
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(
                        response.to_string().into(),
                    ))
                    .await
                    .unwrap();
                }
            });
        let paused = Arc::new(AtomicBool::new(false));
        let (events, _) = tokio::sync::broadcast::channel(16);
        let f = Fabric::connect(&url, "secret".into(), events, t.clone(), paused.clone())
            .await
            .unwrap();
        {
            let mut t = t.lock().unwrap();
            t.connected = true;
            t.session = json!("s");
            t.bodies = json!([{"body":"h","data":{"capabilities":{"moves":moves}}}]);
            t.state = json!({"body":"h","data":{"owner":{"online":true,"player":"p","stop_epoch":1,
                "presence_epoch":1,"delegation_epoch":"d","pos":{"x":10.7,"y":70.0,"z":-5.2}}}});
            t.binding = json!({"turn":"c","body":"h","session":"s","owner":{"player":"p","stop_epoch":1,"presence_epoch":1,"delegation_epoch":"d"}});
            t.product =
                json!({"active":{"correlation":"c","flight":{"id":"a","superseded":false}}});
        }
        let result = tokio::time::timeout(
            Duration::from_secs(10),
            run(
                &json!({"id":"a"}),
                &json!({"params":params}),
                &t,
                &paused,
                Some(&f),
            ),
        )
        .await
        .unwrap();
        let mut calls = Vec::new();
        while let Ok(call) = rx.try_recv() {
            calls.push(call);
        }
        server.abort();
        (result, calls)
    }

    #[tokio::test]
    async fn static_owner_completes_all_laps_around_live_position() {
        let (result, calls) = exercise(
            "fly",
            json!({"radius":4,"height_offset":2,"laps":1}),
            vec![],
            false,
            None,
        )
        .await;
        assert_eq!(result, outcome("done", "orbit_complete"));
        assert_eq!(calls.len(), 8);
        for (k, call) in calls.iter().enumerate() {
            assert_eq!(call["method"], "mc.goto");
            assert_eq!(
                call["params"]["args"],
                waypoint((10, 70, -6), 4, 2, k as u64)
            );
            assert_eq!(call["params"]["deadline_s"], 8);
        }
    }

    #[tokio::test]
    async fn defaults_run_three_laps() {
        let (result, calls) = exercise("fly", json!({}), vec![], false, None).await;
        assert_eq!(result, outcome("done", "orbit_complete"));
        assert_eq!(calls.len(), 24);
        assert_eq!(calls[0]["params"]["args"], waypoint((10, 70, -6), 4, 2, 0));
    }

    #[tokio::test]
    async fn moving_owner_shifts_subsequent_waypoints() {
        let (_, calls) = exercise(
            "fly",
            json!({"radius":3,"height_offset":1,"laps":1}),
            vec![],
            true,
            None,
        )
        .await;
        assert_eq!(calls.len(), 8);
        for (k, call) in calls.iter().enumerate() {
            let center = (10 + 100 * k as i64, 70, -6);
            assert_eq!(call["params"]["args"], waypoint(center, 3, 1, k as u64));
        }
    }

    #[tokio::test]
    async fn walking_body_orbits_at_ground_level() {
        let (result, calls) = exercise(
            "walk",
            json!({"radius":4,"height_offset":6,"laps":1}),
            vec![],
            false,
            None,
        )
        .await;
        assert_eq!(result, outcome("done", "orbit_complete"));
        assert!(calls.iter().all(|c| c["params"]["args"]["y"] == 70));
    }

    #[tokio::test]
    async fn supersede_between_legs_cancels() {
        let (result, calls) = exercise("fly", json!({"laps":2}), vec![], false, Some(3)).await;
        assert_eq!(result, cancelled());
        assert_eq!(calls.len(), 3);
    }

    #[tokio::test]
    async fn fenced_dispatch_is_cancelled() {
        let (result, _) = exercise(
            "fly",
            json!({}),
            vec![json!({"error":{"code":-1,"message":"product dispatch fenced"}})],
            false,
            None,
        )
        .await;
        assert_eq!(result, cancelled());
    }

    #[tokio::test]
    async fn disconnect_is_uncertain_not_superseded() {
        let (result, calls) = exercise("fly", json!({}), vec![Value::Null], false, None).await;
        assert_eq!(result, outcome("uncertain", "orbit_leg_unconfirmed"));
        assert_eq!(calls.len(), 1);
    }

    #[tokio::test]
    async fn failed_leg_stops_orbit() {
        let (result, calls) = exercise(
            "fly",
            json!({}),
            vec![
                json!({"result":{"status":"done"}}),
                json!({"result":{"status":"rejected","code":"not_in_claim"}}),
            ],
            false,
            None,
        )
        .await;
        assert_eq!(result, outcome("rejected", "orbit_leg_failed"));
        assert_eq!(calls.len(), 2);
    }

    #[tokio::test]
    async fn invalid_params_and_missing_fabric() {
        let tmp = tempfile::tempdir().unwrap();
        let t = Telemetry::open(tmp.path()).unwrap();
        let p = AtomicBool::new(false);
        for params in [
            json!({"radius":1}),
            json!({"radius":13}),
            json!({"height_offset":9}),
            json!({"laps":0}),
            json!({"laps":11}),
            json!({"radius":"4"}),
        ] {
            let r = run(&json!({"id":"a"}), &json!({"params":params}), &t, &p, None).await;
            assert_eq!(r["result"]["status"], "rejected");
        }
        let r = run(&json!({"id":"a"}), &json!({"params":{}}), &t, &p, None).await;
        assert_eq!(r["result"]["status"], "uncertain");
    }
}
