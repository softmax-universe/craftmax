#![allow(dead_code)]
include!("support/mod.rs");
use craftmax_minecraft_surface as minecraft;

fn executor_link(e: &Env) -> WorkLink {
    WorkLink {
        role: WorkRole::Executor,
        local_router: e.link_a.remote_router.clone(),
        remote_router: e.link_a.local_router.clone(),
        send_actor: e.link_a.recv_actor.clone(),
        recv_actor: e.link_a.send_actor.clone(),
        witness: WitnessPin::of(&e.b.witness),
        ..e.link_a.clone()
    }
}
fn register(e: &Env, villager: bool) {
    for (n, link) in [(&e.a, e.link_a.clone()), (&e.b, executor_link(e))] {
        minecraft::register(
            &mut n.store.lock().unwrap(),
            &link,
            n.registrar.as_ref().unwrap(),
            &n.witness,
            "h_tavi",
            "village-one",
            villager,
            &NOW,
        )
        .unwrap();
    }
}
fn request(e: &Env) -> Value {
    let mut r = e.request("ab", 5_000_000);
    r.as_object_mut().unwrap().remove("text");
    r["catalog"] = json!(minecraft::PIN.trim());
    r["kind"] = json!("minecraft.villager.move");
    r["body"] = json!("h_tavi");
    r["target"] = json!("village-one");
    r["payload"] = json!({"x":2,"y":78,"z":4});
    r
}
#[tokio::test]
async fn minecraft_catalog_real_authority_peering_assignment_and_completion() {
    let runtime = minecraft::runtime_catalog().unwrap();
    assert_eq!(
        runtime.operation_pin("intent.assign"),
        Some(minecraft::PIN.trim())
    );
    let e = Env::with_catalog(false, true).await;
    register(&e, true);
    let r = request(&e);
    // Caller-controlled scope, owner, pin and payload never grant body authority.
    for (field, bad) in [
        ("body", json!("h_mira")),
        ("target", json!("other-village")),
        ("owner", json!(e.exec)),
        ("catalog", json!("0".repeat(64))),
        ("payload", json!({"x":2,"y":78,"z":4,"body":"h_mira"})),
        ("payload", json!({"x":2.5,"y":78,"z":4})),
    ] {
        let mut bad_request = r.clone();
        bad_request[field] = bad;
        assert!(
            e.a()
                .work_router_admit_request(&e.a.witness, &bad_request, &NOW)
                .is_err(),
            "{field}"
        );
    }
    e.a()
        .work_router_admit_request(&e.a.witness, &r, &NOW)
        .unwrap();
    let id = r["request"].as_str().unwrap();
    assert_eq!(
        e.a_dispatch(id, MsgKind::Request).await.unwrap().as_deref(),
        Some("accepted")
    );
    assert_eq!(
        e.b().work_router_ingest_inbox(true).unwrap(),
        Ingested::Request(id.into())
    );
    assert!(minecraft::assign(&mut e.b(), &e.a.witness, id, true, || NOW).is_err());
    let report = minecraft::execute(
        &e.b.store,
        &e.b.witness,
        id,
        true,
        || NOW,
        |assigned| async move {
            use std::io::Write;
            use std::process::{Command, Stdio};
            let mut child = Command::new("node")
                .arg(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../test/minecraft-native-actuator.mjs"
                ))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            child
                .stdin
                .take()
                .unwrap()
                .write_all(serde_json::to_string(&assigned).unwrap().as_bytes())
                .unwrap();
            let output = child.wait_with_output().unwrap();
            assert!(
                output.status.success(),
                "native-assigned actuator exited {}",
                output.status
            );
            let proof: Value = serde_json::from_slice(&output.stdout).unwrap();
            assert_eq!(proof["applications"], 1);
            assert_eq!(proof["body"], assigned["body"]);
            Ok(proof["report"].clone())
        },
    )
    .await
    .unwrap();
    assert_eq!(report["status"], "succeeded");
    assert!(minecraft::assign(&mut e.b(), &e.b.witness, id, true, || NOW).is_err());
    assert!(minecraft::complete(&mut e.b(), &e.a.witness, &report, &NOW).is_err());
    minecraft::complete(&mut e.b(), &e.b.witness, &report, &NOW).unwrap();
    assert_eq!(
        e.b_dispatch(id, MsgKind::Report).await.unwrap().as_deref(),
        Some("accepted")
    );
    e.a().work_router_ingest_inbox(true).unwrap();
    // The native ledger survives reopen; an already released assignment is never retried.
    let mut reopened = Store::open(&e.b.path).unwrap();
    assert!(minecraft::assign(&mut reopened, &e.b.witness, id, true, || NOW).is_err());
    e.close().await;
}
#[tokio::test]
async fn helper_command_and_actuator_catalogs_have_native_scoped_custody() {
    let runtime = minecraft::helper_runtime_catalog().unwrap();
    assert_eq!(
        runtime.operation_pin("intent.assign"),
        Some(minecraft::HELPER_PIN.trim())
    );
    for commands in [true, false] {
        let e = Env::with_catalog(false, true).await;
        for (n, link) in [(&e.a, e.link_a.clone()), (&e.b, executor_link(&e))] {
            minecraft::register_helper(
                &mut n.store.lock().unwrap(),
                &link,
                n.registrar.as_ref().unwrap(),
                &n.witness,
                "h_tavi",
                "village-one",
                commands,
                &NOW,
            )
            .unwrap();
        }
        let mut r = request(&e);
        r["catalog"] = json!(minecraft::HELPER_PIN.trim());
        r["kind"] = json!(if commands {
            "minecraft.helper.command"
        } else {
            "minecraft.helper.act"
        });
        r["payload"] = if commands {
            json!({"command":"build-shelter","body":"h_allay","at":{"x":2,"y":78,"z":4},"block":"minecraft:oak_planks"})
        } else {
            json!({"op":"mc.goto","args":{"x":2,"y":78,"z":4}})
        };
        for (field, bad) in [
            ("body", json!("h_other")),
            ("catalog", json!(minecraft::PIN.trim())),
            ("owner", json!(e.exec)),
        ] {
            let mut wrong = r.clone();
            wrong[field] = bad;
            assert!(
                e.a()
                    .work_router_admit_request(&e.a.witness, &wrong, &NOW)
                    .is_err()
            );
        }
        let mut wrong = r.clone();
        wrong["kind"] = json!(if commands {
            "minecraft.helper.act"
        } else {
            "minecraft.helper.command"
        });
        assert!(
            e.a()
                .work_router_admit_request(&e.a.witness, &wrong, &NOW)
                .is_err()
        );
        e.a()
            .work_router_admit_request(&e.a.witness, &r, &NOW)
            .unwrap();
        let id = r["request"].as_str().unwrap();
        e.a_dispatch(id, MsgKind::Request).await.unwrap();
        e.b().work_router_ingest_inbox(true).unwrap();
        let assigned = minecraft::assign(&mut e.b(), &e.b.witness, id, true, || NOW).unwrap();
        assert_eq!(assigned, r);
        assert!(minecraft::assign(&mut e.b(), &e.b.witness, id, true, || NOW).is_err());
        if !commands {
            use std::{
                io::Write,
                process::{Command, Stdio},
            };
            let mut child = Command::new("node")
                .arg(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../test/minecraft-native-actuator.mjs"
                ))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            child
                .stdin
                .take()
                .unwrap()
                .write_all(assigned.to_string().as_bytes())
                .unwrap();
            let output = child.wait_with_output().unwrap();
            assert!(output.status.success());
            let proof: Value = serde_json::from_slice(&output.stdout).unwrap();
            assert_eq!(proof["applications"], 1);
            let report = &proof["report"];
            assert_eq!(report["status"], "succeeded");
            minecraft::complete(&mut e.b(), &e.b.witness, report, &NOW).unwrap();
            e.b_dispatch(id, MsgKind::Report).await.unwrap();
            e.a().work_router_ingest_inbox(true).unwrap();
        }
        e.close().await;
    }
}

#[tokio::test]
async fn minecraft_registration_separates_body_kinds_and_registrar_from_consumer() {
    let e = Env::with_catalog(false, true).await;
    assert!(
        minecraft::register(
            &mut e.a(),
            &e.link_a,
            &e.a.witness,
            &e.a.witness,
            "h_tavi",
            "village-one",
            true,
            &NOW
        )
        .is_err()
    );
    register(&e, false);
    assert!(
        e.a()
            .work_router_admit_request(&e.a.witness, &request(&e), &NOW)
            .is_err()
    );
    // Existing scoped links cannot silently rotate from helpers to villagers.
    assert!(
        minecraft::register(
            &mut e.a(),
            &e.link_a,
            e.a.registrar.as_ref().unwrap(),
            &e.a.witness,
            "h_mira",
            "village-one",
            true,
            &NOW
        )
        .is_err()
    );
    e.close().await;
}
