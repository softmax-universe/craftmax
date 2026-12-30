use super::*;
use tokio::net::TcpListener;

#[test]
fn format_hud_sanitizes_mood_and_empty_fallbacks() {
    assert_eq!(
        format_hud("listening", ""),
        ("listening", "🎙 Listening…".into())
    );
    assert_eq!(
        format_hud("partial", "hello\n§a world"),
        ("listening", "🎙 hello world ▌".into())
    );
    assert_eq!(
        format_hud("sending", ""),
        ("thinking", "🎙 Thinking…".into())
    );
    assert_eq!(
        format_hud("final", "Come here"),
        ("working", "🎙 Come here".into())
    );
    assert_eq!(format_hud("clear", "ignored"), ("idle", String::new()));
    assert_eq!(
        normalize_turn(Some("11111111-1111-1111-1111-111111111111")),
        Some("11111111111111111111111111111111".into())
    );
}

#[tokio::test]
async fn external_face_suppresses_voice_and_thought_until_departure() {
    let (hud, received) = goal_harness().await;
    hud.update("h_pip", "listening", "", None);
    settle().await;
    hud.set_external_face(Some("h_pip"), true);
    settle().await;
    assert_eq!(
        received.lock().unwrap().last().unwrap(),
        "helper hud h_pip --mood idle off"
    );
    let count = received.lock().unwrap().len();
    hud.update("h_pip", "partial", "hello", None);
    hud.observe_journal("h_pip", &serde_json::json!({"actions":[{
        "capability":"product.thought", "correlation_id":"mission", "args":{"goal_title":"Build a house"}
    }]}));
    settle().await;
    assert_eq!(received.lock().unwrap().len(), count);
    hud.set_external_face(Some("h_pip"), false);
    settle().await;
    assert_eq!(
        received.lock().unwrap().last().unwrap(),
        "helper hud h_pip --mood idle clear"
    );
    hud.update("h_pip", "listening", "", None);
    settle().await;
    assert!(
        received
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .contains("Listening")
    );
    hud.clear_turn("h_pip", None);
    hud.set_goal("h_pip", "working", Some("Build a house"));
    settle().await;
    assert!(
        received
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .contains("Build a house")
    );
}

#[tokio::test]
async fn face_transitions_preserve_cleared_turn_fences() {
    let (hud, received) = goal_harness().await;
    for clear_while_present in [false, true] {
        let turn = if clear_while_present {
            "during"
        } else {
            "before"
        };
        hud.update("h_pip", "listening", "", Some(turn));
        if !clear_while_present {
            hud.clear_turn("h_pip", Some(turn));
        }
        hud.set_external_face(Some("h_pip"), true);
        if clear_while_present {
            hud.clear_turn("h_pip", Some(turn));
        }
        settle().await;
        hud.set_external_face(Some("h_pip"), false);
        settle().await;
        let count = received.lock().unwrap().len();
        hud.update("h_pip", "final", "stale transcript", Some(turn));
        settle().await;
        assert_eq!(received.lock().unwrap().len(), count);
    }
}

#[tokio::test]
async fn adapter_reset_reconciles_same_body_silent_and_clear() {
    let (hud, received) = goal_harness().await;
    for present in [true, false] {
        hud.set_external_face(Some("h_pip"), present);
        settle().await;
        // Simulate the adapter discarding its applied state on disconnect.
        received.lock().unwrap().clear();
        tokio::time::sleep(IO_TIMEOUT + Duration::from_millis(200)).await;
        let commands = received.lock().unwrap();
        let expected = if present { "off" } else { "clear" };
        assert!(
            commands.iter().any(|c| c.ends_with(expected)),
            "{commands:?}"
        );
    }
}

#[tokio::test]
async fn departure_retries_refusal_and_transport_drop() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(Mutex::new(Vec::<String>::new()));
    let rec = received.clone();
    tokio::spawn(async move {
        let mut clears = 0;
        loop {
            let (mut sock, _) = listener.accept().await.unwrap();
            let (id, _, _) = read_packet(&mut sock).await.unwrap();
            write_packet(&mut sock, id, 2, "").await.unwrap();
            while let Ok((id, _, cmd)) = read_packet(&mut sock).await {
                rec.lock().unwrap().push(cmd.clone());
                if cmd.ends_with("clear") {
                    clears += 1;
                    if clears == 2 {
                        break;
                    } // Drop the transport before acknowledgement.
                    let response = if clears == 1 {
                        "helper: HUD body not found"
                    } else {
                        "helper: HUD updated"
                    };
                    write_packet(&mut sock, id, 0, response).await.unwrap();
                } else {
                    write_packet(&mut sock, id, 0, "helper: HUD updated")
                        .await
                        .unwrap();
                }
            }
        }
    });
    let state = Arc::new(Mutex::new(HudState::new()));
    let notify = Arc::new(Notify::new());
    tokio::spawn(run_actor(
        "127.0.0.1".into(),
        port,
        "pw".into(),
        state.clone(),
        notify.clone(),
    ));
    let hud = RconHud { state, notify };
    hud.set_external_face(Some("h_pip"), true);
    settle().await;
    hud.set_external_face(Some("h_pip"), false);
    hud.set_external_face(Some("h_rebound"), false);
    // Refresh deliberately invalidates last_sent before retrying. Wait for the
    // acknowledged rebound instead of sampling during that transient window.
    tokio::time::timeout(IO_TIMEOUT * 6, async {
        loop {
            let rebound = hud
                .state
                .lock()
                .unwrap()
                .last_sent
                .as_ref()
                .is_some_and(|sent| sent.command() == "helper hud h_rebound --mood idle clear");
            if rebound {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("rebound HUD acknowledged after refusal and transport retry");
    assert!(
        received
            .lock()
            .unwrap()
            .iter()
            .filter(|c| c.ends_with("clear"))
            .count()
            >= 3
    );
    assert_eq!(
        hud.state
            .lock()
            .unwrap()
            .last_sent
            .as_ref()
            .unwrap()
            .command(),
        "helper hud h_rebound --mood idle clear"
    );
    assert!(
        received
            .lock()
            .unwrap()
            .iter()
            .filter(|c| c.as_str() == "helper hud h_pip --mood idle clear")
            .count()
            >= 3
    );
}

#[tokio::test]
async fn external_face_before_binding_and_rebinding() {
    let (hud, received) = goal_harness().await;
    hud.set_external_face(None, true);
    hud.set_external_face(Some("h_first"), true);
    settle().await;
    assert_eq!(
        received.lock().unwrap().last().unwrap(),
        "helper hud h_first --mood idle off"
    );
    hud.set_external_face(Some("h_second"), true);
    settle().await;
    let cmds = received.lock().unwrap().clone();
    assert!(cmds.contains(&"helper hud h_first --mood idle clear".into()));
    assert_eq!(cmds.last().unwrap(), "helper hud h_second --mood idle off");
}

async fn goal_harness() -> (RconHud, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(Mutex::new(Vec::<String>::new()));
    let rec = received.clone();
    tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let (id, _, _) = read_packet(&mut sock).await.unwrap();
        write_packet(&mut sock, id, 0, "").await.unwrap();
        write_packet(&mut sock, id, 2, "").await.unwrap();
        loop {
            match read_packet(&mut sock).await {
                Ok((cid, 2, cmd)) => {
                    rec.lock().unwrap().push(cmd);
                    let _ = write_packet(&mut sock, cid, 0, "helper: HUD updated").await;
                }
                Ok(_) => {}
                // Idle reads time out after IO_TIMEOUT; keep the session open.
                Err(e) if e.to_string().contains("timeout") => {}
                Err(_) => break,
            }
        }
    });
    let state = Arc::new(Mutex::new(HudState::new()));
    let notify = Arc::new(Notify::new());
    tokio::spawn(run_actor(
        "127.0.0.1".into(),
        port,
        "pw".into(),
        state.clone(),
        notify.clone(),
    ));
    (RconHud { state, notify }, received)
}

fn journal(actions: serde_json::Value) -> serde_json::Value {
    serde_json::json!({ "actions": actions })
}

fn thought(title: &str) -> serde_json::Value {
    serde_json::json!({"capability":"product.thought","correlation_id":"m1","args":{"text":null,"goal_title":title}})
}

fn report(status: &str) -> serde_json::Value {
    serde_json::json!({"capability":"product.report","args":{"mission":"m1","intent_status":status}})
}

async fn settle() {
    tokio::time::sleep(Duration::from_millis(120)).await;
}

#[test]
fn trivial_movement_goals_are_recognized() {
    for t in [
        "Come here",
        "Come to the owner",
        "Follow me",
        "Moving",
        "Coming to you",
        "Go to the owner",
        "",
    ] {
        assert!(is_trivial_goal(t), "{t:?} should be trivial");
    }
    for t in [
        "Building a house",
        "Clearing 4 trees",
        "Follow the river and build a bridge",
        "Walk to the village and build a well",
    ] {
        assert!(!is_trivial_goal(t), "{t:?} should be complex");
    }
}

#[tokio::test]
async fn complex_goal_projects_and_completion_clears() {
    let (hud, received) = goal_harness().await;
    hud.observe_journal(
        "h_pip",
        &journal(serde_json::json!([thought("Building a house")])),
    );
    settle().await;
    hud.observe_journal("h_pip", &journal(serde_json::json!([report("working")])));
    settle().await;
    hud.observe_journal("h_pip", &journal(serde_json::json!([report("needs_help")])));
    settle().await;
    hud.observe_journal("h_pip", &journal(serde_json::json!([report("done")])));
    settle().await;
    assert_eq!(
        received.lock().unwrap().clone(),
        vec![
            "helper hud h_pip --mood working Building a house",
            "helper hud h_pip --mood snag Paused",
            "helper hud h_pip --mood idle clear",
        ]
    );
}

#[tokio::test]
async fn cancellation_and_idle_clear_the_goal() {
    for end in ["cancelled", "idle"] {
        let (hud, received) = goal_harness().await;
        hud.observe_journal(
            "h_pip",
            &journal(serde_json::json!([thought("Clearing 4 trees")])),
        );
        settle().await;
        hud.observe_journal("h_pip", &journal(serde_json::json!([report(end)])));
        settle().await;
        assert_eq!(
            received.lock().unwrap().clone(),
            vec![
                "helper hud h_pip --mood working Clearing 4 trees",
                "helper hud h_pip --mood idle clear",
            ],
            "{end}"
        );
    }
}

#[tokio::test]
async fn trivial_movement_goals_stay_silent() {
    let (hud, received) = goal_harness().await;
    for t in ["Come here", "Come to the owner", "Follow me", "Moving"] {
        hud.observe_journal(
            "h_pip",
            &journal(serde_json::json!([thought(t), report("working")])),
        );
        hud.set_goal("h_pip", "working", Some(t));
    }
    settle().await;
    assert!(
        received.lock().unwrap().is_empty(),
        "{:?}",
        received.lock().unwrap()
    );
}

#[tokio::test]
async fn long_goal_titles_are_sanitized_and_bounded() {
    let (hud, received) = goal_harness().await;
    hud.set_goal(
        "h_pip",
        "working",
        Some("Build\n§a an enormous castle with many towers and moats"),
    );
    settle().await;
    let cmds = received.lock().unwrap().clone();
    let text = cmds[0]
        .strip_prefix("helper hud h_pip --mood working ")
        .unwrap();
    assert!(text.chars().count() <= GOAL_MAX_CHARS, "{text}");
    assert!(
        text.starts_with("Build a enormous") || text.starts_with("Build"),
        "{text}"
    );
    assert!(!text.contains('§') && !text.contains('\n'));
}

#[tokio::test]
async fn voice_takes_precedence_then_falls_back_to_goal() {
    let (hud, received) = goal_harness().await;
    hud.set_goal("h_pip", "working", Some("Building a house"));
    settle().await;
    let turn = Some("44444444-4444-4444-4444-444444444444");
    hud.update("h_pip", "listening", "", turn);
    settle().await;
    // A goal update mid-voice must not clobber the voice HUD.
    hud.set_goal("h_pip", "working", Some("Building a tower"));
    settle().await;
    hud.update("h_pip", "sending", "", turn);
    settle().await;
    hud.clear_turn("h_pip", turn);
    settle().await;
    assert_eq!(
        received.lock().unwrap().clone(),
        vec![
            "helper hud h_pip --mood working Building a house",
            "helper hud h_pip --mood listening 🎙 Listening…",
            "helper hud h_pip --mood thinking 🎙 Thinking…",
            "helper hud h_pip --mood working Building a tower",
        ]
    );
}

#[tokio::test]
async fn voice_ttl_expiry_falls_back_to_goal() {
    let (hud, received) = goal_harness().await;
    hud.set_goal("h_pip", "working", Some("Building a house"));
    hud.update("h_pip", "listening", "", None);
    tokio::time::sleep(HUD_TTL + Duration::from_millis(500)).await;
    let cmds = received.lock().unwrap().clone();
    assert_eq!(
        cmds.last().unwrap(),
        "helper hud h_pip --mood working Building a house",
        "{cmds:?}"
    );
    assert!(cmds.iter().any(|c| c.contains("Listening")));
}

#[tokio::test]
async fn rcon_auth_and_hud_fencing_deliver_loopback_commands() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(Mutex::new(Vec::<String>::new()));
    let rec_clone = received.clone();
    tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let (id, kind, pass) = read_packet(&mut sock).await.unwrap();
        assert_eq!((kind, pass.as_str()), (3, "pw"));
        // Emit type=0 value before type=2 auth response per Source RCON spec.
        write_packet(&mut sock, id, 0, "").await.unwrap();
        write_packet(&mut sock, id, 2, "").await.unwrap();
        while let Ok((cid, ckind, cmd)) = read_packet(&mut sock).await {
            if ckind == 2 {
                rec_clone.lock().unwrap().push(cmd);
                let _ = write_packet(&mut sock, cid, 0, "helper: HUD updated").await;
            }
        }
    });
    let state = Arc::new(Mutex::new(HudState::new()));
    let notify = Arc::new(Notify::new());
    tokio::spawn(run_actor(
        "127.0.0.1".into(),
        port,
        "pw".into(),
        state.clone(),
        notify.clone(),
    ));
    let hud = RconHud { state, notify };
    let turn = "11111111-1111-1111-1111-111111111111";
    hud.update("h_pip", "partial", "remove tree", Some(turn));
    tokio::time::sleep(Duration::from_millis(80)).await;
    hud.clear_turn("h_pip", Some("11111111111111111111111111111111"));
    tokio::time::sleep(Duration::from_millis(80)).await;
    // Post-admission hyphenated `final` for cleared turn must be fenced.
    hud.update("h_pip", "final", "remove tree", Some(turn));
    tokio::time::sleep(Duration::from_millis(80)).await;
    // Switching helper bodies clears previous active body before displaying the new one.
    let before = hud.state.lock().unwrap().expires_at;
    hud.update(
        "h_pip",
        "partial",
        "first helper",
        Some("22222222-2222-2222-2222-222222222222"),
    );
    tokio::time::sleep(Duration::from_millis(20)).await;
    let first_exp = hud.state.lock().unwrap().expires_at;
    hud.update(
        "h_pip",
        "partial",
        "first helper",
        Some("22222222-2222-2222-2222-222222222222"),
    );
    let refreshed_exp = hud.state.lock().unwrap().expires_at;
    assert!(refreshed_exp > first_exp && first_exp > before);
    tokio::time::sleep(Duration::from_millis(40)).await;
    hud.update(
        "h_dot",
        "partial",
        "second helper",
        Some("33333333-3333-3333-3333-333333333333"),
    );
    tokio::time::sleep(Duration::from_millis(80)).await;
    let cmds = received.lock().unwrap().clone();
    assert_eq!(
        cmds,
        vec![
            "helper hud h_pip --mood listening 🎙 remove tree ▌",
            "helper hud h_pip --mood idle clear",
            "helper hud h_pip --mood listening 🎙 first helper ▌",
            "helper hud h_pip --mood idle clear",
            "helper hud h_dot --mood listening 🎙 second helper ▌",
        ]
    );
}

#[tokio::test]
async fn final_hud_displays_transcript_for_at_least_two_seconds_across_updates() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(Mutex::new(Vec::<String>::new()));
    let rec_clone = received.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else {
                break;
            };
            let Ok((id, kind, pass)) = read_packet(&mut sock).await else {
                continue;
            };
            assert_eq!((kind, pass.as_str()), (3, "pw"));
            write_packet(&mut sock, id, 0, "").await.unwrap();
            write_packet(&mut sock, id, 2, "").await.unwrap();
            loop {
                let mut len_buf = [0u8; 4];
                if sock.read_exact(&mut len_buf).await.is_err() {
                    break;
                }
                let len = i32::from_le_bytes(len_buf);
                let mut body = vec![0u8; len as usize];
                if sock.read_exact(&mut body).await.is_err() {
                    break;
                }
                let cid = i32::from_le_bytes(body[0..4].try_into().unwrap());
                let ckind = i32::from_le_bytes(body[4..8].try_into().unwrap());
                let cmd =
                    String::from_utf8_lossy(&body[8..body.len().saturating_sub(2)]).into_owned();
                if ckind == 2 {
                    rec_clone.lock().unwrap().push(cmd);
                    let _ = write_packet(&mut sock, cid, 0, "helper: HUD updated").await;
                }
            }
        }
    });
    let state = Arc::new(Mutex::new(HudState::new()));
    let notify = Arc::new(Notify::new());
    tokio::spawn(run_actor(
        "127.0.0.1".into(),
        port,
        "pw".into(),
        state.clone(),
        notify.clone(),
    ));
    let hud = RconHud { state, notify };
    let turn = "44444444444444444444444444444444";
    hud.update("h_pip", "partial", "Trip come here", Some(turn));
    hud.update("h_pip", "final", "Trip come here", Some(turn));
    hud.update("h_pip", "final", "Trip come here", Some(turn));
    tokio::time::sleep(Duration::from_millis(2100)).await;
    assert!(
        !received
            .lock()
            .unwrap()
            .iter()
            .any(|cmd| cmd.ends_with(" clear")),
        "final HUD cleared before 2s hold: {:?}",
        *received.lock().unwrap()
    );
    let deadline = tokio::time::Instant::now() + Duration::from_millis(2500);
    while received.lock().unwrap().last().map(String::as_str)
        != Some("helper hud h_pip --mood idle clear")
        && tokio::time::Instant::now() < deadline
    {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        received
            .lock()
            .unwrap()
            .iter()
            .any(|cmd| cmd == "helper hud h_pip --mood working 🎙 Trip come here"),
        "missing final transcript command: {:?}",
        *received.lock().unwrap()
    );
    assert_eq!(
        received.lock().unwrap().last().map(String::as_str),
        Some("helper hud h_pip --mood idle clear")
    );
}

/// behavior: product.non-retained-plan-progress
#[tokio::test]
async fn host_plan_progress_is_mission_fenced_and_yields_to_voice() {
    let (hud, _) = goal_harness().await;
    hud.observe_journal(
        "h_pip",
        &journal(serde_json::json!([thought("Building a house")])),
    );
    hud.plan_progress("h_pip", "other", 1, 4);
    assert_eq!(
        hud.state.lock().unwrap().goal.as_ref().unwrap().text,
        "Building a house"
    );
    hud.plan_progress("h_pip", "m1", 1, 4);
    assert_eq!(
        hud.state.lock().unwrap().goal.as_ref().unwrap().text,
        "1/4 · Building a house"
    );
    hud.update("h_pip", "partial", "speaking", Some("voice"));
    hud.plan_progress("h_pip", "m1", 2, 4);
    assert_ne!(
        hud.state.lock().unwrap().desired.as_ref().unwrap().text,
        "2/4 · Building a house"
    );
    hud.update("h_pip", "clear", "", Some("voice"));
    assert_eq!(
        hud.state.lock().unwrap().desired.as_ref().unwrap().text,
        "2/4 · Building a house"
    );
    hud.clear_goal("h_pip");
    hud.plan_progress("h_pip", "m1", 3, 4);
    assert!(hud.state.lock().unwrap().goal.is_none());
}
