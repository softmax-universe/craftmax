use super::*;
#[tokio::test]
async fn physical_links_are_independent_native_principals_and_exact_scopes() {
    let temp = tempfile::tempdir().unwrap();
    let mut seat = LocalRouter::provision(&temp.path().join("seat"), "h_helper", "owner-seat")
        .await
        .unwrap();
    let mut allay = seat
        .provision_child(&temp.path().join("allay"), "h_allay", "paper")
        .await
        .unwrap();
    let golem = seat
        .provision_child(&temp.path().join("golem"), "h_golem", "paper")
        .await
        .unwrap();
    assert_eq!(allay.owner(), seat.executor());
    assert_eq!(golem.owner(), seat.executor());
    assert_ne!(allay.executor(), golem.executor());
    assert_ne!(allay.executor(), seat.executor());
    let intent = json!({"request":"51".repeat(16),"owner":allay.owner(),"executor":allay.executor(),"turn":"52".repeat(16),"call":"53".repeat(16),"epoch":1,"deadline":seat.logical_time()+30_000_000,"catalog":craftmax_minecraft_surface::HELPER_PIN.trim(),"kind":"minecraft.helper.query","body":"h_allay","target":"paper","payload":{"what":"inventory"}});
    assert!(
        seat.assign(&intent).await.is_err(),
        "physical work cannot cross command seat"
    );
    let mut foreign = intent.clone();
    foreign["body"] = json!("h_golem");
    assert!(
        allay.assign(&foreign).await.is_err(),
        "body pin is authoritative"
    );
    let assigned = allay.assign(&intent).await.unwrap();
    assert_eq!(assigned, intent);
    let mut report: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_string(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    report["status"] = json!("failed");
    report["summary"] = json!("Explicit test refusal; no Paper actuator exercised");
    report["error"] = json!({"code":"unavailable","message":"test refusal","retryable":false});
    let mut forged = report.clone();
    forged["executor"] = json!(golem.executor());
    assert!(allay.complete(&forged).await.is_err());
    assert_eq!(allay.complete(&report).await.unwrap(), report);
    assert!(
        allay.complete(&report).await.is_err(),
        "terminal receipt replay refused"
    );
    let mut cancelled = intent.clone();
    cancelled["request"] = json!("61".repeat(16));
    cancelled["call"] = json!("62".repeat(16));
    cancelled["deadline"] = json!(seat.logical_time() + 5_000_000);
    let retired_deadline = cancelled["deadline"].as_u64().unwrap();
    let assigned = allay.assign(&cancelled).await.unwrap();
    let cancel: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_string(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    assert_eq!(allay.cancel(&cancel).await.unwrap(), cancel);
    let mut forbidden = cancel;
    forbidden["status"] = json!("succeeded");
    forbidden["summary"] = json!("Deliberate hostile late-success test, not an actuator receipt");
    assert!(
        allay.complete(&forbidden).await.is_err(),
        "cancelled child cannot publish success"
    );
    assert!(
        allay.current() && !allay.pending_expired(),
        "delivered cancellation retired active custody; rejected late receipt cannot revive it"
    );
    tokio::time::sleep(std::time::Duration::from_micros(
        retired_deadline.saturating_sub(seat.logical_time()) + 10_000,
    ))
    .await;
    assert!(allay.current() && !allay.pending_expired());
    // All eight active slots can be reused; cancelled IDs remain in the native
    // ledger and must never be accepted as fresh work.
    for n in 0..8 {
        let mut fresh = intent.clone();
        fresh["request"] = json!(format!("{:032x}", 1000 + n));
        fresh["deadline"] = json!(seat.logical_time() + 30_000_000);
        allay.assign(&fresh).await.unwrap();
    }
    allay.close().await.unwrap();
    seat.close().await.unwrap();
}
#[test]
fn private_protocol_rejects_foreign_tokens_and_unknown_fields() {
    let token = "aa".repeat(32);
    assert!(authenticated(br#"{"auth":"wrong","request":{"op":"tick"}}"#, &token).is_err());
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"tick"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_ok()
    );
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"tick","source":"forged"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_err()
    );
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"event"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_err()
    );
}
#[test]
fn child_motion_never_crosses_command_seat() {
    let config = json!({"owner":"owner","executor":"helper","bodies":[{"body":"h_allay"}]});
    let mut intent = json!({"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","owner":"owner","executor":"helper","payload":{"command":"follow","body":"h_allay"}});
    assert!(validate_command(&intent, &config).is_ok());
    intent["payload"]["command"] = json!("menu");
    assert!(validate_command(&intent, &config).is_ok());
    intent["body"] = json!("h_allay");
    assert!(validate_command(&intent, &config).is_err());
}
/// Build guest first from its own cwd. No network or model; genuine production
/// packaging + native signed Stores + WAMR, not a fixture setup/interpreter.
async fn real_helper() -> (
    tempfile::TempDir,
    HelperGuest,
    LocalRouter,
    PhysicalLinks,
    Value,
) {
    let wasm = std::env::var("HELPER_WASM").expect("set HELPER_WASM to real guest artifact");
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../minecraft-helper");
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("helper-source.tar");
    assert!(
        std::process::Command::new("tar")
            .args(["-cf"])
            .arg(&source)
            .arg("-C")
            .arg(root.join("../.."))
            .args([
                "Cargo.toml", "Cargo.lock", "coglets/minecraft-helper/src",
                "coglets/minecraft-helper/Cargo.toml",
                "coglets/minecraft-helper/helper.catalog.v1.json",
                "coglets/minecraft-helper/helper.catalog.v1.sha256",
                "coglets/minecraft-helper/manifest.json",
                "coglets/minecraft-helper/check.sh",
            ])
            .status()
            .unwrap()
            .success()
    );
    let router = LocalRouter::provision(&temp.path().join("work"), "h_helper", "owner-seat")
        .await
        .unwrap();
    let mut config = json!({"owner":router.owner(),"executor":router.executor(),"router":format!("surface:{}",iroh::SecretKey::generate().public()),"player":"p_owner","command_body":"h_helper","command_target":"owner-seat","bodies":[{"body":"h_allay","target":"paper","class":"allay","actuator":format!("coglet:{}",iroh::SecretKey::generate().public())}]});
    let links = PhysicalLinks::provision(temp.path(), &router, &mut config)
        .await
        .unwrap();
    let guest = HelperGuest::open(
        Path::new(&wasm),
        config.clone(),
        &source,
        &root.join("check.sh"),
        &root.join("manifest.json"),
        temp.path(),
        || router.logical_time(),
    )
    .unwrap();
    (temp, guest, router, links, config)
}
#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_idle_menu_shutdown() {
    let (_temp, mut guest, mut router, mut links, config) = real_helper().await;
    let idle = guest
        .tick(
            router.logical_time(),
            "helper.tick",
            &"00".repeat(16),
            json!({}),
        )
        .unwrap();
    assert_eq!(idle["actions"], json!([]));
    let intent = json!({"request":"11".repeat(16),"owner":router.owner(),"executor":router.executor(),"turn":"22".repeat(16),"call":"33".repeat(16),"epoch":1,"deadline":router.logical_time()+30_000_000,"catalog":craftmax_minecraft_surface::HELPER_PIN.trim(),"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","payload":{"command":"menu","body":"h_allay"}});
    let result = command(
        &mut guest,
        &mut router,
        &mut links,
        &config,
        intent.clone(),
        &"44".repeat(16),
    )
    .await
    .unwrap();
    assert_eq!(result["report"]["status"], "succeeded");
    for field in [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ] {
        assert_eq!(result["report"][field], intent[field]);
    }
    assert_eq!(result["correlation_id"], "44".repeat(16));
    let summary: Value =
        serde_json::from_str(result["report"]["summary"].as_str().unwrap()).unwrap();
    assert_eq!(summary["confirmed_steps"], 0);
    assert!(summary["menu"].as_array().unwrap().contains(&json!("stop")));
    assert!(
        command(
            &mut guest,
            &mut router,
            &mut links,
            &config,
            intent,
            &"44".repeat(16)
        )
        .await
        .is_err(),
        "native replay must refuse"
    );
    router.fence();
    router.close().await.unwrap();
    let stopped = guest.shutdown(router.logical_time() + 1).unwrap();
    assert_eq!(stopped["stopped"], true);
    println!(
        "real helper evidence: {}",
        json!({"idle":idle["record_hash"],"menu":result,"shutdown":stopped})
    );
}

#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_held_physical_bridge_assign_cancel_and_receipt() {
    let (_temp, mut guest, mut router, mut links, config) = real_helper().await;
    links.hold_dispatch(std::time::Duration::from_millis(3400));
    let mut follow = menu_intent(&router, 110, 60_000_000);
    follow["payload"]["command"] = json!("follow");
    let start = std::time::Instant::now();
    let first = command(
        &mut guest,
        &mut router,
        &mut links,
        &config,
        follow,
        &"45".repeat(16),
    )
    .await
    .unwrap();
    assert!(start.elapsed() >= std::time::Duration::from_millis(3400));
    assert_eq!(first["assigned"].as_array().unwrap().len(), 1);
    let mut stop = menu_intent(&router, 111, 60_000_000);
    stop["payload"]["command"] = json!("stop");
    let stopped = command(
        &mut guest,
        &mut router,
        &mut links,
        &config,
        stop,
        &"46".repeat(16),
    )
    .await
    .unwrap();
    assert_eq!(stopped["cancelled"].as_array().unwrap().len(), 1);
    assert_eq!(stopped["assigned"].as_array().unwrap().len(), 1);
    let assigned = &stopped["assigned"][0];
    let mut receipt: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_owned(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    receipt["status"] = json!("failed");
    receipt["summary"] = json!("Deliberate test refusal, not a physical stop receipt");
    receipt["error"] = json!({"code":"unavailable","message":"test refusal","retryable":false});
    let start = std::time::Instant::now();
    let completed = links
        .complete(&mut guest, &mut router, &config, receipt)
        .await
        .unwrap();
    assert!(start.elapsed() >= std::time::Duration::from_millis(3400));
    assert_eq!(completed["report"]["status"], "failed");
    assert_eq!(
        guest.wake_count(),
        3,
        "only follow, stop and receipt may wake WASM"
    );
    router.close().await.unwrap();
    links.close().await.unwrap();
}

fn menu_intent(router: &LocalRouter, id: u64, budget: u64) -> Value {
    json!({"request":format!("{id:032x}"),"owner":router.owner(),"executor":router.executor(),"turn":"22".repeat(16),"call":format!("{id:032x}"),"epoch":1,"deadline":router.logical_time()+budget,"catalog":craftmax_minecraft_surface::HELPER_PIN.trim(),"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","payload":{"command":"menu","body":"h_allay"}})
}

#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_held_native_waits_preserve_surface_not_wakes() {
    let (_temp, mut guest, mut router, mut links, config) = real_helper().await;
    router.hold_dispatch(std::time::Duration::from_millis(3400));
    let intent = menu_intent(&router, 100, 30_000_000);
    let start = std::time::Instant::now();
    // Both assignment and guest-emitted completion independently wait >3s.
    let output = command(
        &mut guest,
        &mut router,
        &mut links,
        &config,
        intent.clone(),
        &"44".repeat(16),
    )
    .await
    .unwrap();
    assert!(start.elapsed() >= std::time::Duration::from_millis(6800));
    assert_eq!(output["report"]["status"], "succeeded");
    assert_eq!(output["report"]["deadline"], intent["deadline"]);
    assert_eq!(guest.wake_count(), 1, "health must not execute guest wakes");

    // The same bounded native wait mechanism covers exact cancellation custody.
    let intent = menu_intent(&router, 101, 30_000_000);
    let assigned = router.assign_live(&mut guest, &intent).await.unwrap();
    let cancel: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_owned(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    let start = std::time::Instant::now();
    assert_eq!(
        router.cancel_live(&mut guest, &cancel).await.unwrap(),
        cancel
    );
    assert!(start.elapsed() >= std::time::Duration::from_millis(3400));
    assert_eq!(guest.wake_count(), 1);
    guest
        .tick(
            router.logical_time(),
            "helper.tick",
            &"00".repeat(16),
            json!({}),
        )
        .unwrap();
    router.close().await.unwrap();
}

#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_idle_expiry_cannot_be_revived_by_native_wait() {
    let (_temp, mut guest, mut router, mut links, config) = real_helper().await;
    tokio::time::sleep(std::time::Duration::from_millis(3200)).await;
    let intent = menu_intent(&router, 102, 30_000_000);
    let error = command(
        &mut guest,
        &mut router,
        &mut links,
        &config,
        intent,
        &"44".repeat(16),
    )
    .await
    .unwrap_err();
    assert!(
        error.to_string().contains("surface liveness lost"),
        "{error}"
    );
    assert_eq!(guest.wake_count(), 0);
    assert!(!router.current(), "uncertain installation is terminal");
    assert!(
        guest
            .tick(
                router.logical_time(),
                "helper.tick",
                &"00".repeat(16),
                json!({})
            )
            .is_err()
    );
}

#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_native_dispatch_timeout_is_not_extended_by_health() {
    let (_temp, mut guest, mut router, _links, _config) = real_helper().await;
    router.hold_dispatch(std::time::Duration::from_secs(6));
    let intent = menu_intent(&router, 105, 30_000_000);
    let start = std::time::Instant::now();
    assert!(router.assign_live(&mut guest, &intent).await.is_err());
    assert!(start.elapsed() >= std::time::Duration::from_secs(5));
    assert!(start.elapsed() < std::time::Duration::from_secs(6));
    assert!(!router.current());
    assert_eq!(guest.wake_count(), 0);
}

#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_native_wait_keeps_original_deadline_and_drop_fence() {
    let (_temp, mut guest, mut router, _links, _config) = real_helper().await;
    router.hold_dispatch(std::time::Duration::from_millis(3400));
    let intent = menu_intent(&router, 103, 1_500_000);
    let start = std::time::Instant::now();
    let error = router.assign_live(&mut guest, &intent).await.unwrap_err();
    assert!(error.to_string().contains("deadline expired"), "{error}");
    assert!(start.elapsed() < std::time::Duration::from_secs(3));
    assert!(!router.current());
    assert_eq!(guest.wake_count(), 0);

    let (_temp2, mut guest2, mut router2, _links2, _config2) = real_helper().await;
    router2.hold_dispatch(std::time::Duration::from_millis(3400));
    let intent2 = menu_intent(&router2, 104, 30_000_000);
    assert!(
        tokio::time::timeout(
            std::time::Duration::from_millis(1200),
            router2.assign_live(&mut guest2, &intent2)
        )
        .await
        .is_err()
    );
    assert!(
        !router2.current(),
        "dropping a heartbeat wait must fence native delivery"
    );
    tokio::time::sleep(std::time::Duration::from_millis(3200)).await;
    assert!(
        guest2
            .tick(
                router2.logical_time(),
                "helper.tick",
                &"00".repeat(16),
                json!({})
            )
            .is_err(),
        "no detached heartbeat survives cancellation"
    );
}
#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_idle_health_does_not_schedule_guest_wakes() {
    let (_temp, mut guest, mut router, mut links, _config) = real_helper().await;
    guest.tick(router.logical_time(), "helper.tick", &"00".repeat(16), json!({})).unwrap();
    let wakes = guest.wake_count();
    for _ in 0..8 {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        guest.health(router.logical_time()).unwrap();
        assert_eq!(guest.wake_count(), wakes, "health is not a new guest decision");
    }
    guest.shutdown(router.logical_time()).unwrap();
    links.close().await.unwrap();
    router.close().await.unwrap();
}
