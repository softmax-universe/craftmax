// behavior: feedback.rejected-turn-event
use super::*;
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio_tungstenite::{
    WebSocketStream,
    tungstenite::{Message, protocol::Role},
};

/// Every delivery is rejected. Returns what reached the guest and the owner's notice.
async fn reject_receipt(cancel_fails: bool) -> (Vec<String>, String) {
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
            peer.next().await.unwrap().unwrap();
            let hello = json!({"jsonrpc":"2.0","id":"hello","result":{"session":"s"}});
            peer.send(Message::Text(hello.to_string().into()))
                .await
                .unwrap();
            peer
        }
    );
    let turn = "a".repeat(32);
    {
        let mut t = telemetry.lock().unwrap();
        t.binding = json!({"body":"h_pip","turn":turn});
        t.product = json!({"active":{"correlation":turn}});
    }
    let (tx, mut rx) = crate::mailbox::channel::<Work>();
    let api = Api {
        skills: std::sync::Arc::new(std::sync::Mutex::new(crate::skills::Store::open().unwrap())),
        skill_cancel: tokio::sync::watch::channel(0).0,
        face: Default::default(),
        settings: settings::SettingsStore::open(root.path()),
        telemetry,
        tx,
        events,
        fabric: Some(fabric.unwrap()),
        paused,
        control: Default::default(),
        last_hud_partial: Default::default(),
        rcon: None,
        authority: String::new(),
    };
    let cancelled = api.skill_cancel.subscribe();
    let guest = tokio::task::spawn_blocking(move || {
        let mut kinds = vec![];
        loop {
            let deadline = std::time::Instant::now() + Duration::from_secs(3);
            let work = rx.recv_deadline(Some(deadline)).unwrap();
            let Command::ProductEvent { kind, .. } = work.command else {
                panic!("unexpected command");
            };
            let cancel = kind == "host.cancel";
            let ok = cancel && !cancel_fails;
            let _ = work.reply.send(if ok {
                Ok(Value::Null)
            } else {
                Err("rejected".into())
            });
            kinds.push(kind);
            if cancel {
                return kinds;
            }
        }
    });
    let adapter = async {
        let frame = peer.next().await.unwrap().unwrap();
        let stop: Value = serde_json::from_str(frame.to_text().unwrap()).unwrap();
        assert_eq!(stop["method"], "mc.stop");
        assert_eq!(stop["params"]["body"], "h_pip");
        let ack =
            json!({"jsonrpc":"2.0","id":stop["id"],"result":{"status":"done","code":"stopped"}});
        peer.send(Message::Text(ack.to_string().into()))
            .await
            .unwrap();
    };
    let payload = json!({"action_id":"a1","outcome_json":"{}"});
    let delivery = crate::product_loop::deliver::event(
        &api,
        crate::guests::BODY,
        "body.receipt",
        json!(turn),
        payload,
    );
    tokio::time::timeout(Duration::from_secs(6), async {
        tokio::join!(delivery, adapter)
    })
    .await
    .unwrap();
    assert!(
        cancelled.has_changed().unwrap(),
        "running skills are cancelled"
    );
    let notice = loop {
        let frame = live.try_recv().unwrap();
        if frame["type"] == "chat" {
            break frame["data"]["text"].as_str().unwrap().to_owned();
        }
    };
    (guest.await.unwrap(), notice)
}

#[tokio::test]
async fn a_twice_rejected_receipt_releases_the_turn_stops_the_body_and_replies() {
    let (kinds, notice) = reject_receipt(false).await;
    assert_eq!(
        kinds,
        [
            "body.receipt",
            "body.receipt",
            "body.receipt",
            "host.cancel"
        ]
    );
    assert!(notice.contains("stopped that request"), "{notice}");
}

#[tokio::test]
async fn a_failed_release_does_not_claim_the_request_stopped() {
    let (_, notice) = reject_receipt(true).await;
    assert!(notice.contains("Please press Stop"), "{notice}");
}
