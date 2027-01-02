// behavior: companion.owner-game-chat
use super::*;
use crate::daemon::{Work, settings};
use crate::mailbox::OwnerRx;
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio_tungstenite::{
    WebSocketStream,
    tungstenite::{Message, protocol::Role},
};

fn fixture(root: &std::path::Path) -> (Api, OwnerRx<Work>) {
    let telemetry = crate::telemetry::Telemetry::open(root).unwrap();
    {
        let mut t = telemetry.lock().unwrap();
        t.connected = true;
        t.session = json!("s");
        t.bodies = json!([{"body":"h_pip"},{"body":"h_dot"}]);
        t.selected = json!("h_pip");
        t.state = json!({"body":"h_pip","data":{"owner":{"player":"p_owner","online":true}}});
    }
    let (tx, rx) = crate::mailbox::channel::<Work>();
    let api = Api {
        skills: std::sync::Arc::new(std::sync::Mutex::new(crate::skills::Store::open().unwrap())),
        skill_cancel: tokio::sync::watch::channel(0).0,
        face: Default::default(),
        settings: settings::SettingsStore::open(root),
        telemetry,
        tx,
        events: tokio::sync::broadcast::channel(8).0,
        fabric: None,
        paused: Default::default(),
        control: Default::default(),
        last_hud_partial: Default::default(),
        rcon: None,
        authority: String::new(),
    };
    (api, rx)
}

fn said(seq: u64, body: &str, player: &str, text: &str) -> Value {
    json!({"body":body,"seq":seq,"at":1,"data":{"player":player,"text":text,
        "owner_snapshot":{"yaw":seq}}})
}

/// The next command the owner thread would receive, as (turn, text, heard).
async fn next(rx: OwnerRx<Work>) -> (OwnerRx<Work>, String, String, Option<Value>) {
    tokio::task::spawn_blocking(move || {
        let mut rx = rx;
        let work = rx
            .recv_deadline(Some(std::time::Instant::now() + Duration::from_secs(3)))
            .unwrap();
        let Command::Ingress {
            turn, text, heard, ..
        } = work.command
        else {
            panic!("unexpected command");
        };
        let _ = work.reply.send(Ok(Value::Null));
        (rx, turn, text, heard)
    })
    .await
    .unwrap()
}

#[tokio::test]
async fn only_the_selected_bodys_owner_is_admitted_once() {
    let root = tempfile::tempdir().unwrap();
    let (api, rx) = fixture(root.path());
    let mut heard = Heard::new(api.clone());
    heard.admit(&said(1, "h_dot", "p_owner", "Dot, dig"));
    heard.admit(&said(2, "h_pip", "p_guest", "Pip, dig"));
    heard.admit(&said(3, "h_pip", "p_owner", " \u{7} "));
    heard.admit(&said(4, "h_pip", "p_owner", &"x".repeat(4097)));
    api.paused.store(true, Ordering::SeqCst);
    heard.admit(&said(5, "h_pip", "p_owner", "Pip, while paused"));
    api.paused.store(false, Ordering::SeqCst);
    heard.admit(&said(6, "h_pip", "p_owner", "Pip,\u{7}dig\n"));
    heard.admit(&said(6, "h_pip", "p_owner", "Pip,\u{7}dig\n"));
    heard.admit(&said(7, "h_pip", "p_owner", "Pip, again"));

    let (rx, first, text, data) = next(rx).await;
    assert_eq!(text, "Pip, dig");
    assert_eq!(data, Some(json!({"owner_snapshot":{"yaw":6}})));
    let (_, second, text, _) = next(rx).await;
    assert_eq!(text, "Pip, again");
    assert_ne!(first, second);
}

#[tokio::test]
async fn the_observe_loop_routes_chat_without_waiting_for_the_owner() {
    let root = tempfile::tempdir().unwrap();
    let (api, rx) = fixture(root.path());
    let (events, live) = tokio::sync::broadcast::channel(8);
    let telemetry = api.telemetry.clone();
    let observe = tokio::spawn(crate::product_loop::observe(api, live, telemetry));
    for seq in 1..=2 {
        events
            .send(json!({"type":"fabric.event","data":{"method":"mc.heard",
                "params":said(seq, "h_pip", "p_owner", "Pip, hello")}}))
            .unwrap();
    }
    drop(events);
    // Nothing has answered the first utterance, yet the loop drains and exits.
    tokio::time::timeout(Duration::from_secs(3), observe)
        .await
        .unwrap()
        .unwrap();
    let (rx, ..) = next(rx).await;
    next(rx).await;
}

#[test]
fn chat_keeps_its_own_bounded_snapshot() {
    let state = json!({"data":{"owner":{"snapshot":{"yaw":1}}}});
    let chat =
        |snapshot: Value| owner_snapshot(&json!({"heard":{"owner_snapshot":snapshot}}), &state);
    assert_eq!(chat(json!({"yaw":2})).as_deref(), Some(r#"{"yaw":2}"#));
    assert_eq!(chat(Value::Null), None);
    assert_eq!(chat(json!({"yaw":"x".repeat(4096)})), None);
    for voice in [Value::Null, json!({"heard":null})] {
        assert_eq!(
            owner_snapshot(&voice, &state).as_deref(),
            Some(r#"{"yaw":1}"#)
        );
    }
}

/// A companion wired to an in-memory adapter; yields every call the adapter receives.
async fn wired(root: &std::path::Path) -> (Api, OwnerRx<Work>, mpsc::UnboundedReceiver<Value>) {
    let (mut api, rx) = fixture(root);
    let (client, server) = tokio::io::duplex(65536);
    let socket = WebSocketStream::from_raw_socket(client, Role::Client, None).await;
    let (calls, received) = mpsc::unbounded_channel();
    let (fabric, ()) = tokio::join!(
        crate::fabric::Fabric::attach(
            socket,
            "ws://127.0.0.1:0",
            "fixture".into(),
            api.events.clone(),
            api.telemetry.clone(),
            api.paused.clone()
        ),
        async {
            let mut peer = WebSocketStream::from_raw_socket(server, Role::Server, None).await;
            peer.next().await.unwrap().unwrap();
            let hello = json!({"jsonrpc":"2.0","id":"hello","result":
                {"session":"s","bodies":[{"body":"h_pip"},{"body":"h_dot"},{"body":"h_bo"}]}});
            peer.send(Message::Text(hello.to_string().into()))
                .await
                .unwrap();
            tokio::spawn(async move {
                while let Some(Ok(frame)) = peer.next().await {
                    if let Message::Text(text) = frame {
                        let _ = calls.send(serde_json::from_str(&text).unwrap());
                    }
                }
            });
        }
    );
    api.fabric = Some(fabric.unwrap());
    {
        let mut t = api.telemetry.lock().unwrap();
        for (body, player) in [
            ("h_dot", "p_owner"),
            ("h_pip", "p_owner"),
            ("h_bo", "p_guest"),
        ] {
            t.wire(&json!({"method":"mc.state","params":{"body":body,
                "data":{"owner":{"player":player,"online":true}}}}));
        }
        t.select("h_pip").unwrap();
    }
    (api, rx, received)
}

/// Every call the adapter got, after any delayed or rate-limit window has passed.
async fn sent(calls: &mut mpsc::UnboundedReceiver<Value>) -> Vec<(String, String)> {
    tokio::time::sleep(Duration::from_secs(11)).await;
    std::iter::from_fn(|| calls.try_recv().ok())
        .map(|call| {
            assert_eq!(call["method"], "mc.reply");
            let params = &call["params"];
            (
                params["body"].as_str().unwrap().to_owned(),
                params["args"]["text"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

fn line(body: &str, text: &str) -> Vec<(String, String)> {
    vec![(body.to_owned(), text.to_owned())]
}

#[tokio::test(start_paused = true)]
async fn a_paused_companion_tells_its_owner_once_and_admits_nothing() {
    let root = tempfile::tempdir().unwrap();
    let (api, mut rx, mut calls) = wired(root.path()).await;
    let mut heard = Heard::new(api.clone());
    api.paused.store(true, Ordering::SeqCst);
    heard.admit(&said(1, "h_pip", "p_guest", "Pip, dig"));
    heard.admit(&said(2, "h_bo", "p_guest", "Bo, dig"));
    heard.admit(&said(3, "h_bo", "p_owner", "Bo, dig"));
    assert_eq!(sent(&mut calls).await, vec![]);

    let event = said(4, "h_pip", "p_owner", "Pip, Dot, dig");
    heard.admit(&event);
    heard.admit(&said(5, "h_dot", "p_owner", "Pip, Dot, dig"));
    assert_eq!(sent(&mut calls).await, line("h_pip", PAUSED));
    heard.admit(&event);
    assert_eq!(sent(&mut calls).await, vec![]);

    // The rate limit holds back a second, distinct request inside its window.
    heard.admit(&said(6, "h_dot", "p_owner", "Dot, follow"));
    tokio::time::sleep(Duration::from_secs(1)).await;
    heard.admit(&said(7, "h_dot", "p_owner", "Dot, please"));
    assert_eq!(sent(&mut calls).await, line("h_dot", PAUSED));

    assert!(api.paused.load(Ordering::SeqCst));
    assert!(rx.recv_deadline(Some(std::time::Instant::now())).is_err());
}

#[tokio::test(start_paused = true)]
async fn an_unselected_helper_tells_its_owner_once_and_selection_stays() {
    let root = tempfile::tempdir().unwrap();
    let (api, mut rx, mut calls) = wired(root.path()).await;
    let mut heard = Heard::new(api.clone());
    heard.admit(&said(1, "h_dot", "p_guest", "Dot, follow"));
    heard.admit(&said(2, "h_bo", "p_guest", "Bo, follow"));
    assert_eq!(sent(&mut calls).await, vec![]);

    let event = said(3, "h_dot", "p_owner", "Dot, follow");
    heard.admit(&event);
    assert_eq!(sent(&mut calls).await, line("h_dot", NOT_SELECTED));
    heard.admit(&event);
    assert_eq!(sent(&mut calls).await, vec![]);
    assert_eq!(api.telemetry.lock().unwrap().selected, "h_pip");
    assert!(rx.recv_deadline(Some(std::time::Instant::now())).is_err());
}

#[tokio::test(start_paused = true)]
async fn no_notice_when_the_selected_helper_takes_the_same_message() {
    let root = tempfile::tempdir().unwrap();
    let (api, _rx, mut calls) = wired(root.path()).await;
    let mut heard = Heard::new(api);
    // Either body may be reported first.
    heard.admit(&said(1, "h_dot", "p_owner", "Dot, Pip, follow"));
    heard.admit(&said(2, "h_pip", "p_owner", "Dot, Pip, follow"));
    assert_eq!(sent(&mut calls).await, vec![]);
    heard.admit(&said(3, "h_pip", "p_owner", "Pip, Dot, stay"));
    heard.admit(&said(4, "h_dot", "p_owner", "Pip, Dot, stay"));
    assert_eq!(sent(&mut calls).await, vec![]);
}
