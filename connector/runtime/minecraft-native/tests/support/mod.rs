// Adapted from the authorized Coglet main abeac8bf WorkRouter peering fixture.
// Real loopback iroh + enrolled Authority + on-disk Stores; no model/API calls.
use coglet_hub::{
    Error, Store,
    memory_boundary::Witness,
    peering::{
        AuthorityLayer, OriginBinding, PeerLinkPin, PeerRoutePin, PeeringLimits, PeeringRouter,

    },
    work_router::{Ingested, MsgKind, WitnessPin, WorkClock, WorkLink, WorkRole, drive},
};
use coglet_proto::{
    authority::{Authority, Grant, Scope},
    peering::{PEERING_ALPN, PeeringHandler, PeeringSession},
    signing,
};
use iroh::{Endpoint, EndpointAddr, SecretKey, endpoint::presets};
use serde_json::{Value, json};
use std::{
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};

const CAPS: [&str; 3] = ["intent.request", "intent.cancel", "intent.report"];
struct Node {
    _dir: tempfile::TempDir,
    path: std::path::PathBuf,
    store: Arc<Mutex<Store>>,
    authority: Authority,
    witness: Witness,
    registrar: Option<Witness>,
}
/// Authenticated runtime for `coglet`: enrolled hub, exact scope/grant, signed delegation.
fn node(coglet: &SecretKey) -> Node {
    node_catalog(coglet, false)
}
fn node_catalog(coglet: &SecretKey, catalog: bool) -> Node {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("kernel.db");
    let store = Store::open(&path).unwrap();
    let authority = Authority::open(&path).unwrap();
    let hub = SecretKey::generate().public();
    let device = SecretKey::generate().public();
    let target = format!("coglet:{}", coglet.public());
    let scope = Scope {
        actor: format!("hub:{hub}"),
        ticket: None,
    };
    let grant = Grant {
        method: "hub.inbox".into(),
        target: Some(target.clone()),
        generation: 5,
        expires: u64::MAX,
    };
    let registrar_grant = Grant {
        method: "manage.write".into(),
        ..grant.clone()
    };
    let grants = if catalog {
        vec![grant.clone(), registrar_grant.clone()]
    } else {
        vec![grant.clone()]
    };
    authority.open_window(Duration::from_secs(60)).unwrap();
    let invite = authority
        .issue_invite(hub, Duration::from_secs(60), grants)
        .unwrap();
    authority.enroll(hub, Some(&invite)).unwrap();
    authority.provision_scope(hub, &scope, &grant).unwrap();
    if catalog {
        authority
            .provision_scope(hub, &scope, &registrar_grant)
            .unwrap();
    }
    let statement = json!({"purpose":"delegation","coglet":target,"hub":hub.to_string(),"device":device.to_string(),"generation":4,"expires":u64::MAX,"methods":if catalog {vec!["hub.inbox","manage.write"]}else{vec!["hub.inbox"]}});
    let sig = coglet.sign(&signing::preimage("delegation", &statement).unwrap());
    authority.accept_delegation(hub,device,&target,&json!({"statement":statement,"signer":coglet.public().to_string(),"signature":hex::encode(sig.to_bytes())}),||Some(10)).unwrap();
    Node {
        _dir: dir,
        path,
        store: Arc::new(Mutex::new(store)),
        authority,
        registrar: catalog.then(|| Witness {
            hub,
            device,
            target: target.clone(),
            scope: scope.clone(),
            grant: registrar_grant,
            delegation_generation: 4,
        }),
        witness: Witness {
            hub,
            device,
            target,
            scope,
            grant,
            delegation_generation: 4,
        },
    }
}

const NOW: WorkClock = WorkClock {
    unix_s: Some(100),
    logical_us: Some(100),
};
fn at(us: u64) -> WorkClock {
    WorkClock {
        unix_s: Some(100),
        logical_us: Some(us),
    }
}

struct Env {
    a: Node, // origin router (Softmax) + Face runtime
    b: Node, // executor router + consumer runtime
    hub_a: String,
    hub_b: String,
    owner: String,
    face: String,
    exec: String,
    link_a: WorkLink,
    ep_a: Endpoint,
    ep_b: Endpoint,
    sess_a: PeeringSession,
    sess_b: PeeringSession,
    tasks: Vec<tokio::task::JoinHandle<()>>,
}
fn actor(c: &str) -> String {
    c.repeat(32)
}
#[allow(clippy::too_many_arguments)]
fn pin_peering(
    s: &mut Store,
    household: &str,
    local: &str,
    remote: &str,
    attending: &str,
    face: &str,
    exec: &str,
    remote_actor: &str,
    local_is_origin: bool,
) {
    s.peering_pin_link(&PeerLinkPin {
        household: household.into(),
        local_router: local.into(),
        remote_router: remote.into(),
        attending: attending.into(),
    })
    .unwrap();
    for cap in CAPS {
        // Forward caps run origin->executor (face -> exec); report the other way.
        let (sender, receiver, origin, target) = if cap == "intent.report" {
            if local_is_origin {
                (remote, local, exec, face)
            } else {
                (local, remote, exec, face)
            }
        } else if local_is_origin {
            (local, remote, face, exec)
        } else {
            (remote, local, face, exec)
        };
        s.peering_pin_route(&PeerRoutePin {
            household: household.into(),
            sender: sender.into(),
            receiver: receiver.into(),
            origin: origin.into(),
            target: target.into(),
            capability: cap.into(),
        })
        .unwrap();
        s.peering_pin_origin_binding(&OriginBinding {
            sender: remote.into(),
            origin: if cap == "intent.report" {
                exec.into()
            } else {
                face.into()
            },
            actor: remote_actor.into(),
            ticket: None,
        })
        .unwrap();
        for layer in AuthorityLayer::ALL {
            s.peering_set_layer_grant(layer, cap, true).unwrap();
        }
    }
}

impl Env {
    async fn new() -> Self {
        Self::with_face_owner(false).await
    }
    async fn with_face_owner(face_is_owner: bool) -> Self {
        Self::with_catalog(face_is_owner, false).await
    }
    async fn with_catalog(face_is_owner: bool, catalog: bool) -> Self {
        let face_key = SecretKey::generate();
        let exec_key = SecretKey::generate();
        let (a, b) = if catalog {
            (node_catalog(&face_key, true), node_catalog(&exec_key, true))
        } else {
            (node(&face_key), node(&exec_key))
        };
        let mk = || async {
            Endpoint::builder(presets::Minimal)
                .alpns(vec![PEERING_ALPN.to_vec()])
                .bind_addr(SocketAddr::from(([127, 0, 0, 1], 0)))
                .unwrap()
                .bind()
                .await
                .unwrap()
        };
        let (ep_a, ep_b) = (mk().await, mk().await);
        let (hub_a, hub_b) = (format!("hub:{}", ep_a.id()), format!("hub:{}", ep_b.id()));
        let household = "7".repeat(32);
        let face = a.witness.target.clone();
        let exec = b.witness.target.clone();
        let owner = if face_is_owner {
            face.clone()
        } else {
            format!("coglet:{}", "0b".repeat(32))
        };
        let (actor_a, actor_b) = (actor("a1"), actor("b2"));
        pin_peering(
            &mut a.store.lock().unwrap(),
            &household,
            &hub_a,
            &hub_b,
            &hub_a,
            &face,
            &exec,
            &actor_b,
            true,
        );
        pin_peering(
            &mut b.store.lock().unwrap(),
            &household,
            &hub_b,
            &hub_a,
            &hub_a,
            &face,
            &exec,
            &actor_a,
            false,
        );
        let link =
            |role, local: &str, remote: &str, send: &str, recv: &str, w: &Witness| WorkLink {
                role,
                household: household.clone(),
                local_router: local.into(),
                remote_router: remote.into(),
                origin: face.clone(),
                owner: owner.clone(),
                executor: exec.clone(),
                send_actor: send.into(),
                send_ticket: None,
                recv_actor: recv.into(),
                recv_ticket: None,
                private: None,
                clock_offset: 0,
                witness: WitnessPin::of(w),
            };
        let link_a = link(
            WorkRole::Origin,
            &hub_a,
            &hub_b,
            &actor_a,
            &actor_b,
            &a.witness,
        );
        let link_b = link(
            WorkRole::Executor,
            &hub_b,
            &hub_a,
            &actor_b,
            &actor_a,
            &b.witness,
        );
        a.store
            .lock()
            .unwrap()
            .work_router_pin_link(&link_a)
            .unwrap();
        b.store
            .lock()
            .unwrap()
            .work_router_pin_link(&link_b)
            .unwrap();

        let router = |ep: &Endpoint, n: &Node| {
            Arc::new(PeeringRouter::new(
                ep.id(),
                n.store.clone(),
                Arc::new(|| Some(100)),
                Arc::new(|| true),
                PeeringLimits::default(),
            ))
        };
        let (ra, rb) = (router(&ep_a, &a), router(&ep_b, &b));
        let b_listen = ep_b.clone();
        let accepted = tokio::spawn(async move { b_listen.accept().await.unwrap().await.unwrap() });
        let addr_b = EndpointAddr::new(ep_b.id())
            .with_ip_addr(ep_b.bound_sockets().into_iter().next().unwrap());
        let conn_a = ep_a.connect(addr_b, PEERING_ALPN).await.unwrap();
        let conn_b = accepted.await.unwrap();
        let sess_a = PeeringSession::new(conn_a, ep_a.id()).unwrap();
        let sess_b = PeeringSession::new(conn_b, ep_b.id()).unwrap();
        let tasks = vec![
            tokio::spawn({
                let s = sess_a.clone();
                async move {
                    let _ = s.serve(ra as Arc<dyn PeeringHandler>).await;
                }
            }),
            tokio::spawn({
                let s = sess_b.clone();
                async move {
                    let _ = s.serve(rb as Arc<dyn PeeringHandler>).await;
                }
            }),
        ];
        for (sess, s, r, c) in [
            (&sess_a, &hub_a, &hub_b, "81"),
            (&sess_b, &hub_b, &hub_a, "82"),
        ] {
            let reply = sess
                .enroll(json!({"method":"peer.enroll","correlation_id":c.repeat(16),"household":household,
                    "sender":s,"receiver":r,"attending":hub_a,"offer":{"versions":["0.1"]}}))
                .await
                .unwrap();
            assert_eq!(reply["method"], "peer.enrolled");
        }
        Self {
            a,
            b,
            hub_a,
            hub_b,
            owner,
            face,
            exec,
            link_a,
            ep_a,
            ep_b,
            sess_a,
            sess_b,
            tasks,
        }
    }
    fn ctx(&self) -> drive::DriveContext {
        drive::DriveContext {
            authority_current: Arc::new(|| true),
            clock: Arc::new(|| NOW),
            receiver_clock_offset: Some(0),
        }
    }
    fn request(&self, id: &str, deadline: u64) -> Value {
        json!({"request":id.repeat(16),"owner":self.owner,"executor":self.exec,
               "turn":"22".repeat(16),"call":"33".repeat(16),"epoch":1,"deadline":deadline,
               "kind":"ask","text":"what is on my calendar"})
    }
    fn complete(&self, req: &Value, status: &str) -> Value {
        let mut r = json!({"request":req["request"],"owner":req["owner"],"executor":req["executor"],
              "turn":req["turn"],"call":req["call"],"epoch":req["epoch"],"deadline":req["deadline"],
              "status":status,"summary":"done"});
        if status == "failed" {
            r["error"] = json!({"code":"unavailable","message":"x","retryable":false});
        }
        r
    }
    async fn a_dispatch(&self, req: &str, kind: MsgKind) -> Result<Option<String>, Error> {
        drive::dispatch(
            &self.a.store,
            &self.sess_a,
            &self.ctx(),
            WorkRole::Origin,
            req,
            kind,
        )
        .await
    }
    async fn b_dispatch(&self, req: &str, kind: MsgKind) -> Result<Option<String>, Error> {
        drive::dispatch(
            &self.b.store,
            &self.sess_b,
            &self.ctx(),
            WorkRole::Executor,
            req,
            kind,
        )
        .await
    }
    fn a(&self) -> std::sync::MutexGuard<'_, Store> {
        self.a.store.lock().unwrap()
    }
    fn b(&self) -> std::sync::MutexGuard<'_, Store> {
        self.b.store.lock().unwrap()
    }
    async fn close(self) {
        for t in &self.tasks {
            t.abort();
        }
        self.ep_a.close().await;
        self.ep_b.close().await;
    }
}
