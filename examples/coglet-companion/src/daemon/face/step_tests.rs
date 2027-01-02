//! `step` frames against the Hub's rules: opt-in, open turn only, codes only.
use super::*;

fn hub(hub_steps: bool) -> (Face, mpsc::Receiver<Value>) {
    let face = Face {
        hub_mode: true,
        hub_steps,
        ..Default::default()
    };
    let (tx, rx) = mpsc::channel(128);
    *face.domain.lock().unwrap() = Some(tx);
    *face.domain_request.lock().unwrap() = Some(("turn".into(), "request".into()));
    bind(&face, "build", "turn", false);
    (face, rx)
}

// behavior: product.hub-turn-steps
#[tokio::test]
async fn a_hub_without_opt_in_never_gets_a_step() {
    let (face, mut rx) = hub(false);
    face.step(&json!("build"), "mc.place", None, None);
    assert!(rx.try_recv().is_err());
}

#[tokio::test]
async fn steps_carry_only_codes_and_only_into_the_open_turn() {
    let (face, mut rx) = hub(true);
    face.step(
        &json!("build"),
        "mc.place",
        Some("occupied"),
        Some(Duration::from_millis(30)),
    );
    assert_eq!(
        rx.try_recv().unwrap(),
        json!({"kind":"step","id":"request","tool":"mc.place","error":"occupied","took_ms":30})
    );
    face.step(&json!("build"), "plan", Some("Not a code"), None);
    assert_eq!(
        rx.try_recv().unwrap(),
        json!({"kind":"step","id":"request","tool":"plan"})
    );
    face.step(&json!("other build"), "mc.place", None, None);
    face.step(&json!("build"), "Home/secret", None, None);
    face.finish("turn", true).await;
    assert_eq!(rx.try_recv().unwrap()["kind"], "done");
    face.step(&json!("build"), "mc.place", None, None);
    assert!(rx.try_recv().is_err());
}

#[tokio::test]
async fn steps_stop_at_the_hub_limit_and_leave_room_to_answer() {
    let (face, mut rx) = hub(true);
    for _ in 0..100 {
        face.step(&json!("build"), "mc.query", None, None);
    }
    assert_eq!(std::iter::from_fn(|| rx.try_recv().ok()).count(), 64);

    let (face, _) = hub(true);
    let (tx, mut rx) = mpsc::channel(32);
    *face.domain.lock().unwrap() = Some(tx);
    for _ in 0..40 {
        face.step(&json!("build"), "mc.query", None, None);
    }
    assert_eq!(std::iter::from_fn(|| rx.try_recv().ok()).count(), 24);
}

#[tokio::test]
async fn a_rejected_plan_is_reported_before_the_answer() {
    let (face, mut rx) = hub(true);
    let state =
        json!({"active":{"validation_errors":[{"code":"invalid_plan","reason":"private"}]}});
    let events = json!([{"kind":"model.result","correlation_id":"build","payload":{}}]);
    on_journal(
        &face,
        &json!({"events":events,"actions":[],
            "output_files":{"/data/minecraft-product.json":hex::encode(state.to_string())}}),
    )
    .await;
    assert_eq!(
        rx.try_recv().unwrap(),
        json!({"kind":"step","id":"request","tool":"plan.check","error":"invalid_plan"})
    );
    // The last refusal has no job left to read.
    on_journal(
        &face,
        &json!({"events":events,"actions":[
            {"capability":"face.say","args":{"text":"I couldn't use that plan."}},
            {"capability":"product.report","args":{"status":"refused","intent_status":"failed"}}]}),
    )
    .await;
    assert_eq!(rx.try_recv().unwrap()["tool"], "plan.check");
    assert_eq!(rx.try_recv().unwrap()["kind"], "speech");
    assert_eq!(rx.try_recv().unwrap()["kind"], "done");
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn no_frame_follows_the_terminal_of_a_displaced_request() {
    for _ in 0..5000 {
        let (face, mut rx) = hub(true);
        let start = Arc::new(std::sync::Barrier::new(2));
        let (other, gate) = (face.clone(), start.clone());
        let runtime = tokio::runtime::Handle::current();
        let work = std::thread::spawn(move || {
            gate.wait();
            for _ in 0..8 {
                other.step(&json!("build"), "mc.place", None, None);
                let mood = Mood {
                    name: "happy".into(),
                    intensity: 1,
                    duration_ms: 1,
                };
                runtime.block_on(other.mood("turn", mood)).unwrap();
            }
        });
        start.wait();
        domain::replace_request(&face, "next", "request-next".into()).await;
        work.join().unwrap();
        let late = std::iter::from_fn(|| rx.try_recv().ok())
            .skip_while(|frame| frame["kind"] != "error")
            .skip(1)
            .find(|frame| frame["id"] == "request");
        assert_eq!(late, None);
    }
}
