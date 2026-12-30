use super::*;
use futures_util::{SinkExt, StreamExt};
use tokio::io::DuplexStream;
use tokio_tungstenite::{
    WebSocketStream,
    tungstenite::{Message, protocol::Role},
};

type Peer = WebSocketStream<DuplexStream>;
async fn read(peer: &mut Peer, method: &str) -> Value {
    let frame = peer.next().await.unwrap().unwrap();
    let req: Value = serde_json::from_str(frame.to_text().unwrap()).unwrap();
    assert_eq!(req["method"], method);
    assert!(req["params"].get("_restore_fence").is_none());
    assert!(req["params"].get("_product_action").is_none());
    assert!(req["params"]["args"].get("_undo_part").is_none());
    req
}
async fn send(peer: &mut Peer, value: Value) {
    peer.send(Message::Text(value.to_string().into()))
        .await
        .unwrap();
}
async fn done(peer: &mut Peer, req: &Value, code: &str, evidence: Value) {
    send(peer,json!({"jsonrpc":"2.0","id":req["id"],"result":{"status":"done","code":code,"note":"","evidence":evidence}})).await;
}
fn point(y: i64) -> Value {
    json!({"x":1,"y":y,"z":3})
}

async fn exercise(cancel: &str) {
    let root = tempfile::tempdir().unwrap();
    let telemetry = crate::telemetry::Telemetry::open(root.path()).unwrap();
    let (events, mut live) = broadcast::channel(64);
    let paused = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let (client, server) = tokio::io::duplex(65536);
    let socket = WebSocketStream::from_raw_socket(client, Role::Client, None).await;
    let (fabric, mut peer) = tokio::join!(
        Fabric::attach(
            socket,
            "ws://127.0.0.1:0",
            "fixture".into(),
            events.clone(),
            telemetry.clone(),
            paused.clone()
        ),
        async {
            let mut peer = WebSocketStream::from_raw_socket(server, Role::Server, None).await;
            read(&mut peer, "hello").await;
            send(
                &mut peer,
                json!({"jsonrpc":"2.0","id":"hello","result":{"session":"s"}}),
            )
            .await;
            peer
        }
    );
    let fabric = fabric.unwrap();
    send(
        &mut peer,
        json!({"jsonrpc":"2.0","method":"body.appeared","params":{"body":"h_pip",
        "data":{"capabilities":{"creative":true}}}}),
    )
    .await;
    let owner = json!({"player":"owner","online":true,"stop_epoch":"initial","presence_epoch":"p","delegation_epoch":"d"});
    send(&mut peer,json!({"jsonrpc":"2.0","method":"mc.state","params":{"body":"h_pip",
        "data":{"owner":owner,"scan":[{"pos":point(65),"block":"minecraft:stone"},{"pos":point(67),"block":"minecraft:air"},{"pos":point(68),"block":"minecraft:air"}]}}})).await;
    while live.recv().await.unwrap()["data"]["method"] != "mc.state" {}
    let turn = "a".repeat(32);
    for (y, from, part) in [
        (65, "stone", "Roof"),
        (66, "air", "Roof"),
        (67, "air", "Roof"),
        (68, "air", "Walls"),
    ] {
        {
            let mut t = telemetry.lock().unwrap();
            t.binding = json!({"body":"h_pip","turn":turn,"session":"s","owner":owner});
            t.product = json!({"active":{"correlation":turn,"flight":{"id":format!("act-{y}")}}});
        }
        let action = json!({"id":format!("act-{y}"),"correlation_id":turn});
        let program = json!({"program":"build_plan","params":{"steps":[{"op":"mc.place","part_id":part,
            "args":{"x":1,"y":y,"z":3,"block":"minecraft:oak_planks"}}]}});
        let (receipt, ()) = tokio::join!(
            crate::product_loop::program::run(
                "build_plan",
                &action,
                &program,
                &telemetry,
                &paused,
                Some(&fabric),
                None,
            ),
            async {
                let req = read(&mut peer, "mc.place").await;
                done(&mut peer,&req,"placed",json!({"changed":[{"pos":point(y),"from":format!("minecraft:{from}"),"to":"minecraft:oak_planks"}]})).await;
            }
        );
        assert_eq!(receipt["result"]["status"], "done");
        let update = live.recv().await.unwrap();
        assert_eq!(update["type"], "creative.undo");
        assert_eq!(update["data"]["creative_undo"]["cells"], y - 64);
    }
    let view = telemetry.lock().unwrap().undo_view();
    assert_eq!(view["parts"][0]["cells"], 3);
    assert_eq!(view["parts"][0]["unknown"], 1);
    if cancel == "skipped_fill" {
        let action = json!({"id":"act-68","correlation_id":turn});
        let plan = json!({"program":"build_plan","params":{"steps":[{"op":"mc.fill_area",
            "args":{"x":1,"x2":1,"y":68,"y2":68,"z":3,"z2":3,
                "block":"minecraft:stone","mode":"overwrite"}}]}});
        let (outcome, ()) = tokio::join!(
            crate::product_loop::program::run(
                "build_plan",
                &action,
                &plan,
                &telemetry,
                &paused,
                Some(&fabric),
                None,
            ),
            async {
                let fill = read(&mut peer, "mc.fill_area").await;
                assert_eq!(fill["params"]["args"]["mode"], "overwrite");
                done(
                    &mut peer,
                    &fill,
                    "ok",
                    json!({"completed":0,"changed":[],
                    "skipped":[{"pos":point(68),"code":"protected"}]}),
                )
                .await;
            }
        );
        assert_eq!(outcome["result"]["status"], "done");
        assert_eq!(outcome["result"]["evidence"]["changed"], json!([]));
        assert_eq!(outcome["result"]["evidence"]["fill_skipped"], true);
        return;
    }
    if matches!(
        cancel,
        "disconnect_move" | "disconnect_write" | "superseded"
    ) {
        let action = json!({"id":"act-68","correlation_id":turn});
        let program = json!({"program":"undo_last"});
        let (outcome, ()) = tokio::join!(
            crate::product_loop::program::run(
                "undo_last",
                &action,
                &program,
                &telemetry,
                &paused,
                Some(&fabric),
                None,
            ),
            async {
                let nav = read(&mut peer, "mc.goto").await;
                done(&mut peer, &nav, "arrived", json!({})).await;
                let write = read(&mut peer, "mc.dig").await;
                assert_eq!(write["params"]["args"]["y"], 68);
                done(
                    &mut peer,
                    &write,
                    "ok",
                    json!({"changed":[{
                        "pos":point(68),"from":"minecraft:oak_planks","to":"minecraft:air"
                    }]}),
                )
                .await;
                let nav = read(&mut peer, "mc.goto").await;
                if cancel == "superseded" {
                    telemetry.lock().unwrap().product["active"]["flight"]["superseded"] =
                        json!(true);
                    done(&mut peer, &nav, "arrived", json!({})).await;
                    return;
                }
                if cancel == "disconnect_write" {
                    done(&mut peer, &nav, "arrived", json!({})).await;
                    read(&mut peer, "mc.dig").await;
                }
                peer.close(None).await.unwrap();
            }
        );
        assert_eq!(outcome["result"]["status"], "needs_help");
        let evidence = &outcome["result"]["evidence"];
        assert_eq!(evidence["restored"], 1);
        assert_eq!(evidence["changed"][0]["pos"], point(68));
        assert_eq!(
            evidence["evict_bounds"],
            json!({"min":point(68),"max":point(68)})
        );
        if cancel == "superseded" {
            assert_eq!(
                telemetry.lock().unwrap().undo_view()["parts"][0]["attempted"],
                0
            );
        }
        return;
    }
    let (tx, mut rx) = crate::mailbox::channel();
    let api = Api {
        skills: std::sync::Arc::new(std::sync::Mutex::new(crate::skills::Store::open().unwrap())),
        skill_cancel: tokio::sync::watch::channel(0).0,
        face: Default::default(),
        settings: crate::daemon::settings::SettingsStore::open(root.path()),
        telemetry,
        tx,
        events,
        fabric: Some(fabric.clone()),
        paused,
        control: Default::default(),
        last_hud_partial: Default::default(),
        rcon: None,
        authority: String::new(),
    };
    assert!(run(&api, &turn, &turn, &turn, &None).await.is_err());
    if cancel == "task" {
        let mut t = api.telemetry.lock().unwrap();
        t.committed(&json!({"actions":[{"capability":"product.report","args":{"mission":turn,"status":"done"}}]})).unwrap();
        assert_eq!(t.undo_view()["parts"][1]["terminal"], true);
    }
    // Keep a real builder call pending until the fixture sees the Stop.
    let builder = fabric.clone();
    let pending = tokio::spawn(async move {
        builder
            .call(
                "mc.place".into(),
                json!({"body":"h_pip","args":{"x":1,"y":69,"z":3,
            "block":"minecraft:stone"},"deadline_s":10,"_product_action":"act-68"}),
            )
            .await
    });
    let in_flight = read(&mut peer, "mc.place").await;
    let worker = tokio::task::spawn_blocking(move || {
        let work = rx
            .recv_deadline(Some(std::time::Instant::now() + Duration::from_secs(3)))
            .unwrap();
        assert!(matches!(work.command, Command::Stop { .. }));
        work.reply.send(Ok(json!({}))).unwrap();
    });
    let rotation = json!({"jsonrpc":"2.0","method":"body.stopped","params":{"body":"h_pip","data":{"stop_epoch":"rotated","reason":"owner_stop"}}});
    let part = (cancel != "task").then(|| "Roof".into());
    let (result, ()) = tokio::join!(run(&api, &turn, &turn, &turn, &part), async {
        let stop = read(&mut peer, "mc.stop").await;
        if cancel == "during" {
            send(&mut peer, rotation.clone()).await;
        }
        send(&mut peer,json!({"jsonrpc":"2.0","id":in_flight["id"],"result":{"status":"cancelled","code":"stopped","evidence":{"changed":[]}}})).await;
        if cancel == "refused" {
            send(&mut peer,json!({"jsonrpc":"2.0","id":stop["id"],"result":{"status":"rejected","code":"busy"}})).await;
            return;
        }
        done(
            &mut peer,
            &stop,
            "stopped",
            json!({"cancelled":in_flight["id"]}),
        )
        .await;
        if cancel == "during" {
            return;
        }
        for (y, method, to) in [
            (68, "mc.dig", "minecraft:air"),
            (67, "mc.dig", "minecraft:air"),
            (65, "mc.place", "minecraft:stone"),
        ] {
            if y == 68 && part.is_some() {
                continue;
            }
            let nav = read(&mut peer, "mc.goto").await;
            assert_eq!(nav["params"]["args"]["y"], y + 2);
            if cancel == "epoch" && y == 65 {
                send(&mut peer, rotation.clone()).await;
            }
            if cancel == "reselect" {
                api.telemetry.lock().unwrap().select("h_pip").unwrap();
            }
            if cancel == "resume" {
                api.paused.store(false, std::sync::atomic::Ordering::SeqCst);
            }
            if cancel == "stop" {
                let (ack, ()) = tokio::join!(
                    fabric.call(
                        "mc.stop".into(),
                        json!({"body":"h_pip","args":{},"deadline_s":5})
                    ),
                    async {
                        let stop = read(&mut peer, "mc.stop").await;
                        done(&mut peer, &stop, "stopped", json!({"cancelled":nav["id"]})).await;
                    }
                );
                ack.unwrap();
            }
            done(&mut peer, &nav, "arrived", json!({})).await;
            if matches!(cancel, "stop" | "resume" | "reselect") || (cancel == "epoch" && y == 65) {
                return;
            }
            let write = read(&mut peer, method).await;
            assert_eq!(write["params"]["args"]["y"], y);
            done(
                &mut peer,
                &write,
                "ok",
                json!({"changed":[{"pos":point(y),"from":"minecraft:oak_planks","to":to}]}),
            )
            .await;
        }
    });
    worker.await.unwrap();
    assert_eq!(
        pending.await.unwrap().unwrap()["result"]["status"],
        "cancelled"
    );
    if cancel.is_empty() || cancel == "task" {
        let result = result.unwrap();
        assert_eq!(result["restored"], if part.is_some() { 2 } else { 3 });
        assert_eq!(result["skipped"], 1);
        let mut updates = Vec::new();
        while let Ok(v) = live.try_recv() {
            if v["type"] == "build-plan" {
                updates.push(v["data"]["restore"]["to"].clone());
            }
        }
        if part.is_none() {
            assert_eq!(updates.remove(0), "minecraft:air");
        }
        assert_eq!(
            updates,
            vec![json!("minecraft:air"), json!("minecraft:stone")]
        );
        send(&mut peer,json!({"jsonrpc":"2.0","method":"body.appeared","params":{"body":"h_pip","data":{"capabilities":{}}}})).await;
        let lost = live.recv().await.unwrap();
        assert_eq!(lost["type"], "creative.undo");
        assert!(lost["data"]["creative_undo"].is_null());
    } else if cancel == "refused" {
        assert_eq!(result.unwrap_err(), "Unified Stop refused");
    } else {
        assert!(result.unwrap_err().contains("fenced"));
        if matches!(cancel, "stop" | "resume" | "reselect") {
            assert_eq!(
                api.telemetry.lock().unwrap().undo_view()["parts"][0]["attempted"],
                0
            );
        }
    }
}

#[tokio::test]
async fn creative_restore_over_fabric() {
    for cancellation in [
        "", "task", "refused", "during", "epoch", "stop", "resume", "reselect",
    ] {
        tokio::time::timeout(Duration::from_secs(6), exercise(cancellation))
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn partial_product_restore_retains_evidence() {
    for failure in ["disconnect_move", "disconnect_write", "superseded"] {
        tokio::time::timeout(Duration::from_secs(6), exercise(failure))
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn build_plan_reports_protected_fill_skip() {
    tokio::time::timeout(Duration::from_secs(6), exercise("skipped_fill"))
        .await
        .unwrap();
}
