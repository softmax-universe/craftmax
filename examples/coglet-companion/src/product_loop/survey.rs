//! Bounded, receipt-confirmed inspection flight while Slow plans the build.
use super::*;
use program::{authorized_body, receipt_status};

fn outcome(status: &str, code: &str) -> Value {
    json!({"source":"actor","result":{"status":status,"code":code}})
}
fn ended() -> Value {
    outcome("done", "survey_ended")
}
fn cancelled() -> Value {
    outcome("cancelled", "superseded")
}
fn vantage(x: i64, y: i64, z: i64, offset: (i64, i64, i64), r: i64) -> Value {
    json!({"x":(x + offset.0).clamp(-30_000_000,30_000_000),
        "y":(y + offset.1).clamp(-64,319),
        "z":(z + offset.2).clamp(-30_000_000,30_000_000),"r":r})
}

pub(super) async fn run(
    action: &Value,
    program: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    let coords = ["x", "y", "z"].map(|key| program["params"][key].as_i64());
    let [Some(x), Some(y), Some(z)] = coords else {
        return outcome("rejected", "missing_coord");
    };
    if !(-30_000_000..=30_000_000).contains(&x)
        || !(-30_000_000..=30_000_000).contains(&z)
        || !(-64..=319).contains(&y)
    {
        return outcome("rejected", "invalid_region");
    }
    let Some(fabric) = fabric else {
        return outcome("uncertain", "fabric_unavailable");
    };
    let walking = telemetry.lock().ok().is_some_and(|t| {
        t.bodies
            .as_array()
            .into_iter()
            .flatten()
            .find(|b| b["body"] == t.binding["body"])
            .and_then(|b| b.pointer("/data/capabilities/moves"))
            .is_some_and(|moves| moves != "fly")
    });
    if walking {
        return ended();
    }
    let until = tokio::time::Instant::now() + Duration::from_secs(25);
    let offsets = [(3, 3, 0), (0, 4, 3), (-3, 3, 0), (0, 3, -3)];
    let mut leg = 0usize;
    loop {
        let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
            return cancelled();
        };
        if tokio::time::Instant::now() >= until {
            return ended();
        }
        let (offset, radius, deadline) = if leg == 0 {
            ((0, 3, 0), 2, 10)
        } else {
            (offsets[(leg - 1) % offsets.len()], 1, 5)
        };
        let result = tokio::time::timeout_at(
            until,
            fabric.call(
                "mc.goto".into(),
                json!({"body":body,"args":vantage(x,y,z,offset,radius),
                "deadline_s":deadline,"_product_action":action["id"]}),
            ),
        )
        .await;
        match result {
            Ok(Ok(receipt))
                if receipt
                    .pointer("/error/message")
                    .and_then(Value::as_str)
                    .is_some_and(|err| {
                        is_superseded_dispatch(err) || err.contains("product dispatch fenced")
                    }) =>
            {
                return cancelled();
            }
            Ok(Ok(receipt)) => match receipt_status(&receipt) {
                Some("done") => (),
                Some("cancelled") => return cancelled(),
                _ => return ended(),
            },
            Ok(Err(err))
                if is_superseded_dispatch(&err)
                    || err.contains("product dispatch fenced")
                    || authorized_body(telemetry, paused, &action["id"], None).is_none() =>
            {
                return cancelled();
            }
            _ => return ended(),
        }
        leg += 1;
        // Leg zero flies immediately; each subsequent vantage has a gentle hover.
        for _ in 0..4 {
            if authorized_body(telemetry, paused, &action["id"], None).is_none() {
                return cancelled();
            }
            tokio::time::sleep_until(
                (tokio::time::Instant::now() + Duration::from_millis(100)).min(until),
            )
            .await;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::telemetry::Telemetry;
    use futures_util::{SinkExt, StreamExt};

    #[test]
    fn coordinate_clamping() {
        assert_eq!(
            vantage(30_000_000, 319, -30_000_000, (3, 4, -3), 1),
            json!({"x":30_000_000,"y":319,"z":-30_000_000,"r":1})
        );
        assert_eq!(
            vantage(-30_000_000, -64, 30_000_000, (-3, -4, 3), 1),
            json!({"x":-30_000_000,"y":-64,"z":30_000_000,"r":1})
        );
    }

    async fn exercise(moves: &str, reply: Value, expected_calls: usize) -> (Value, Vec<Value>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let server =
            tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc":"2.0","id":"hello","result":{"session":"s","bodies":[{"body":"h"}]}
            }).to_string().into())).await.unwrap();
                let mut calls = 0;
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) =
                    ws.next().await
                {
                    let req: Value = serde_json::from_str(&text).unwrap();
                    calls += 1;
                    tx.send(req.clone()).unwrap();
                    let response = if calls >= expected_calls {
                        reply.clone()
                    } else {
                        json!({"result":{"status":"done"}})
                    };
                    let mut response = response;
                    response["jsonrpc"] = json!("2.0");
                    response["id"] = req["id"].clone();
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(
                        response.to_string().into(),
                    ))
                    .await
                    .unwrap();
                }
            });
        let tmp = tempfile::tempdir().unwrap();
        let t = Telemetry::open(tmp.path()).unwrap();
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
            t.state = json!({"body":"h","data":{"owner":{"online":true,"player":"p","stop_epoch":1,"presence_epoch":1,"delegation_epoch":"d"}}});
            t.binding = json!({"turn":"c","body":"h","session":"s","owner":{"player":"p","stop_epoch":1,"presence_epoch":1,"delegation_epoch":"d"}});
            t.product =
                json!({"active":{"correlation":"c","flight":{"id":"a","superseded":false}}});
        }
        let result = tokio::time::timeout(
            Duration::from_secs(5),
            run(
                &json!({"id":"a"}),
                &json!({"params":{"x":30_000_000,"y":319,"z":-30_000_000}}),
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
    async fn flying_leg_zero_and_orbit() {
        let (result, calls) = exercise(
            "fly",
            json!({"result":{"status":"rejected","code":"not_in_claim"}}),
            5,
        )
        .await;
        assert_eq!(result, ended());
        assert_eq!(calls.len(), 5);
        for (i, offset) in [(0, 3, 0), (3, 3, 0), (0, 4, 3), (-3, 3, 0), (0, 3, -3)]
            .into_iter()
            .enumerate()
        {
            assert_eq!(calls[i]["method"], "mc.goto");
            assert_eq!(
                calls[i]["params"]["args"],
                vantage(
                    30_000_000,
                    319,
                    -30_000_000,
                    offset,
                    if i == 0 { 2 } else { 1 }
                )
            );
            assert_eq!(
                calls[i]["params"]["deadline_s"],
                if i == 0 { 10 } else { 5 }
            );
            // Fabric consumes the action fence before writing to the adapter.
            assert!(calls[i]["params"].get("_product_action").is_none());
        }
    }

    #[tokio::test]
    async fn walking_body_never_dispatches() {
        let (result, calls) = exercise("walk", json!({"result":{"status":"done"}}), 0).await;
        assert_eq!(result, ended());
        assert!(calls.is_empty());
    }

    #[tokio::test]
    async fn fenced_dispatch_is_cancelled() {
        let (result, _) = exercise(
            "fly",
            json!({"error":{"code":-1,"message":"product dispatch fenced"}}),
            1,
        )
        .await;
        assert_eq!(result, cancelled());
    }

    #[tokio::test]
    async fn claim_refusal_ends_survey() {
        let (result, _) = exercise(
            "fly",
            json!({"result":{"status":"rejected","code":"not_in_claim"}}),
            1,
        )
        .await;
        assert_eq!(result, ended());
    }

    #[tokio::test]
    async fn invalid_coordinates_and_missing_fabric() {
        let tmp = tempfile::tempdir().unwrap();
        let t = Telemetry::open(tmp.path()).unwrap();
        let p = AtomicBool::new(false);
        for params in [
            json!({}),
            json!({"x":0.5,"y":0,"z":0}),
            json!({"x":30_000_001,"y":0,"z":0}),
            json!({"x":0,"y":320,"z":0}),
        ] {
            assert_eq!(
                run(&json!({"id":"a"}), &json!({"params":params}), &t, &p, None).await["result"]["status"],
                "rejected"
            );
        }
        assert_eq!(
            run(
                &json!({"id":"a"}),
                &json!({"params":{"x":0,"y":0,"z":0}}),
                &t,
                &p,
                None
            )
            .await["result"]["status"],
            "uncertain"
        );
    }
}
