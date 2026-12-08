#![allow(dead_code)]
// Reuse the existing public Slice1 loopback enrollment fixture, not a live host.
include!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../../connector/runtime/minecraft-native/tests/support/mod.rs"
));
use craftmax_minecraft_surface as minecraft;

pub struct VillageLink {
    e: Env,
}
impl VillageLink {
    pub async fn new(config: &mut Value) -> Self {
        let e = Env::with_catalog(true, true).await;
        let executor = WorkLink {
            role: WorkRole::Executor,
            local_router: e.link_a.remote_router.clone(),
            remote_router: e.link_a.local_router.clone(),
            send_actor: e.link_a.recv_actor.clone(),
            recv_actor: e.link_a.send_actor.clone(),
            witness: WitnessPin::of(&e.b.witness),
            ..e.link_a.clone()
        };
        for (node, link) in [(&e.a, e.link_a.clone()), (&e.b, executor)] {
            minecraft::register(
                &mut node.store.lock().unwrap(),
                &link,
                node.registrar.as_ref().unwrap(),
                &node.witness,
                config["body"].as_str().unwrap(),
                config["target"].as_str().unwrap(),
                true,
                &NOW,
            )
            .unwrap();
        }
        config["coglet"] = json!(e.owner);
        config["executor"] = json!(e.exec);
        Self { e }
    }
    pub async fn perform(&self, request: &Value, listener: &Value, time: u64) -> Value {
        let e = &self.e;
        let clock = at(time);
        let mut bad = request.clone();
        bad["body"] = json!("h_foreign");
        assert!(
            e.a()
                .work_router_admit_request(&e.a.witness, &bad, &clock)
                .is_err()
        );
        e.a()
            .work_router_admit_request(&e.a.witness, request, &clock)
            .unwrap();
        let id = request["request"].as_str().unwrap();
        let ctx = drive::DriveContext {
            authority_current: Arc::new(|| true),
            clock: Arc::new(move || clock),
            receiver_clock_offset: Some(0),
        };
        assert_eq!(
            drive::dispatch(
                &e.a.store,
                &e.sess_a,
                &ctx,
                WorkRole::Origin,
                id,
                MsgKind::Request
            )
            .await
            .unwrap()
            .as_deref(),
            Some("accepted")
        );
        assert_eq!(
            e.b().work_router_ingest_inbox(true).unwrap(),
            Ingested::Request(id.into())
        );
        let assigned = minecraft::assign(&mut e.b(), &e.b.witness, id, true, || clock).unwrap();
        use std::{
            io::Write,
            process::{Command, Stdio},
        };
        let mut child = Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/surface-fixture.mjs"
            ))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(
                serde_json::to_vec(&json!({"assigned":assigned,"listener":listener,"time":time}))
                    .unwrap()
                    .as_slice(),
            )
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        let proof: Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(proof["report"]["status"], "succeeded");
        minecraft::complete(&mut e.b(), &e.b.witness, &proof["report"], &clock).unwrap();
        assert_eq!(
            drive::dispatch(
                &e.b.store,
                &e.sess_b,
                &ctx,
                WorkRole::Executor,
                id,
                MsgKind::Report
            )
            .await
            .unwrap()
            .as_deref(),
            Some("accepted")
        );
        assert!(matches!(
            e.a().work_router_ingest_inbox(true).unwrap(),
            Ingested::Report { terminal: true, .. }
        ));
        assert!(minecraft::assign(&mut e.b(), &e.b.witness, id, true, || clock).is_err());
        proof
    }
    pub async fn close(self) {
        self.e.close().await;
    }
}
