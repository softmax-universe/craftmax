//! Offline Hub framing proof; no model, TTS, or live-world completion claim.
use super::*;

fn hub() -> (Face, mpsc::Receiver<Value>) {
    let face = Face {
        hub_mode: true,
        ..Default::default()
    };
    let (tx, rx) = mpsc::channel(32);
    *face.domain.lock().unwrap() = Some(tx);
    (face, rx)
}
fn journal(text: Option<&str>, status: &str) -> Value {
    let mut actions = vec![json!({"capability":"product.report","args":{"intent_status":status}})];
    if let Some(text) = text {
        actions.insert(0, json!({"capability":"face.say","args":{"text":text}}));
    }
    json!({"events":[{"kind":"model.result","correlation_id":"build"}],"actions":actions})
}
async fn bind_request(face: &Face, turn: &str) {
    *face.domain_request.lock().unwrap() = Some((turn.into(), format!("request-{turn}")));
    bind(face, "build", turn, false);
}

// behavior: product.voice-response-lifecycle
#[tokio::test]
async fn acknowledgement_finishes_voice_response_without_waiting_for_build_terminal() {
    let (face, mut rx) = hub();
    bind_request(&face, "house").await;
    tokio::time::timeout(
        Duration::from_millis(100),
        on_journal(&face, &journal(Some("Building you a house."), "working")),
    )
    .await
    .unwrap();
    let speech = rx.try_recv().unwrap();
    assert_eq!(speech["kind"], "speech");
    assert_eq!(speech["id"], "request-house");
    let done = rx
        .try_recv()
        .expect("ack must close response now, not after 25 seconds");
    assert_eq!(done["kind"], "done");
    assert_eq!(done["id"], "request-house");
    assert!(face.binding.lock().unwrap().is_none());
    assert!(face.domain_request.lock().unwrap().is_none());
    assert!(rx.try_recv().is_err());
}

#[tokio::test]
async fn rapid_wall_edit_gets_own_response_and_later_build_update_is_proactive() {
    let (face, mut rx) = hub();
    face.hub_present
        .store(true, std::sync::atomic::Ordering::SeqCst);
    for (turn, text) in [
        ("house", "Building you a house."),
        ("red", "Updating the walls."),
    ] {
        bind_request(&face, turn).await;
        on_journal(&face, &journal(Some(text), "working")).await;
        assert_eq!(rx.try_recv().unwrap()["id"], format!("request-{turn}"));
        let done = rx
            .try_recv()
            .expect("follow-up must not displace an open response");
        assert_eq!(done["kind"], "done");
        assert_eq!(done["id"], format!("request-{turn}"));
    }
    on_journal(&face, &journal(Some("The walls are finished."), "done")).await;
    let update = rx.try_recv().unwrap();
    assert_eq!(update["kind"], "proactive");
    assert_eq!(
        update["event"]["payload"]["text"],
        "The walls are finished."
    );
    assert!(rx.try_recv().is_err());
}

#[tokio::test]
async fn stale_terminal_journal_cannot_close_a_newer_build_response() {
    let (face, mut rx) = hub();
    bind_request(&face, "new-turn").await;
    face.binding
        .lock()
        .unwrap()
        .as_mut()
        .unwrap()
        .correlation_id = "new-build".into();
    on_journal(&face, &journal(None, "failed")).await;
    assert!(rx.try_recv().is_err());
    assert_eq!(
        face.domain_request.lock().unwrap().as_ref().unwrap().0,
        "new-turn"
    );
    assert_eq!(
        face.binding
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .correlation_id,
        "new-build"
    );
}

#[tokio::test]
async fn mood_or_planning_alone_does_not_complete_an_unanswered_response() {
    let (face, mut rx) = hub();
    bind_request(&face, "house").await;
    let mut pending = journal(None, "working");
    pending["actions"].as_array_mut().unwrap().push(json!({"capability":"face.mood","args":{"name":"thinking","intensity":50,"duration_ms":100}}));
    on_journal(&face, &pending).await;
    assert_eq!(rx.try_recv().unwrap()["kind"], "mood");
    assert!(rx.try_recv().is_err());
    assert!(face.binding.lock().unwrap().is_some());
    on_journal(&face, &journal(None, "failed")).await;
    assert_eq!(rx.try_recv().unwrap()["kind"], "error");
}
