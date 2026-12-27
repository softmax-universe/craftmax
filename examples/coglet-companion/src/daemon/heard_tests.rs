// behavior: companion.owner-game-chat
use super::*;
use crate::daemon::{Work, settings};
use crate::mailbox::OwnerRx;
use std::time::Duration;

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
    let chat = |snapshot: Value| {
        owner_snapshot(&json!({"heard":{"owner_snapshot":snapshot}}), &state)
    };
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
