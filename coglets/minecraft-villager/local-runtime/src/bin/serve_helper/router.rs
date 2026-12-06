//! Owner-helper command-seat router. Separate from all physical actuator links.
//! Derived from the local body router; exact signed native authority at both stores.
//! This is not managed network enrollment. The embedding supervisor owns Paper,
//! receives assigned work over private IPC and must invalidate that actuator on
//! EOF/timeout before calling close. No fixture provenance or fixed clocks.
use anyhow::{Context, Result, ensure};
use coglet_hub::{
    Store,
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
    collections::BTreeMap,
    fs,
    net::SocketAddr,
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const CAPS: [&str; 3] = ["intent.request", "intent.cancel", "intent.report"];
const LIFETIME: Duration = Duration::from_secs(1800);
fn native<T>(v: std::result::Result<T, coglet_hub::Error>) -> Result<T> {
    v.map_err(|e| anyhow::anyhow!("native router: {e:?}"))
}
fn unix() -> Option<u64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
}

/// Dropping an in-flight native delivery is authority loss too. A timeout or
/// cancelled future must not leave a live installation with uncertain custody.
struct DeliveryGuard(Arc<AtomicBool>, bool);
impl DeliveryGuard {
    fn commit(mut self) {
        self.1 = false;
    }
}
impl Drop for DeliveryGuard {
    fn drop(&mut self) {
        if self.1 {
            self.0.store(false, Ordering::SeqCst);
        }
    }
}

struct Seat {
    store: Arc<Mutex<Store>>,
    // Authority uses the same database, but holds no transaction across await.
    _authority: Authority,
    consumer: Witness,
    registrar: Witness,
}
impl Seat {
    fn new(path: &Path, key: &SecretKey, expires: u64) -> Result<Self> {
        let store = native(Store::open(path))?;
        let authority = Authority::open(path)?;
        let hub = SecretKey::generate().public();
        let device = SecretKey::generate().public();
        let target = format!("coglet:{}", key.public());
        let scope = Scope {
            actor: format!("hub:{hub}"),
            ticket: None,
        };
        let consumer = Grant {
            method: "hub.inbox".into(),
            target: Some(target.clone()),
            generation: 1,
            expires,
        };
        let registrar = Grant {
            method: "manage.write".into(),
            ..consumer.clone()
        };
        authority.open_window(Duration::from_secs(30))?;
        let invitation = authority.issue_invite(
            hub,
            Duration::from_secs(30),
            vec![consumer.clone(), registrar.clone()],
        )?;
        authority.enroll(hub, Some(&invitation))?;
        authority.provision_scope(hub, &scope, &consumer)?;
        authority.provision_scope(hub, &scope, &registrar)?;
        let statement = json!({"purpose":"delegation", "coglet":target,"hub":hub.to_string(),
            "device":device.to_string(),"generation":1,"expires":expires,"methods":["hub.inbox","manage.write"]});
        let signature = key.sign(&signing::preimage("delegation", &statement)?);
        authority.accept_delegation(
            hub,
            device,
            &target,
            &json!({"statement":statement,
            "signer":key.public().to_string(),"signature":hex::encode(signature.to_bytes())}),
            unix,
        )?;
        let witness = |grant| Witness {
            hub,
            device,
            target: target.clone(),
            scope: scope.clone(),
            grant,
            delegation_generation: 1,
        };
        Ok(Self {
            store: Arc::new(Mutex::new(store)),
            _authority: authority,
            consumer: witness(consumer),
            registrar: witness(registrar),
        })
    }
}

/// Signing keys stay private to trusted provisioning; callers obtain only
/// public principal IDs. A bridge cannot reopen a namespace or resume old work.
pub struct LocalRouter {
    origin: Seat,
    executor: Seat,
    executor_key: SecretKey,
    origin_link: WorkLink,
    executor_link: WorkLink,
    origin_endpoint: Endpoint,
    executor_endpoint: Endpoint,
    origin_session: PeeringSession,
    executor_session: PeeringSession,
    tasks: Vec<tokio::task::JoinHandle<()>>,
    live: Arc<AtomicBool>,
    start: Instant,
    expires: u64,
    pending: BTreeMap<String, Value>,
    used: usize,
    closed: bool,
    #[cfg(test)]
    dispatch_delay: Duration,
}
impl LocalRouter {
    /// Every body gets independently signed principals, a separate pair of
    /// databases and exact body/catalog/target links. The containing parent path
    /// must be private; `directory` itself MUST NOT already exist.
    pub async fn provision(directory: &Path, body: &str, target: &str) -> Result<Self> {
        Self::provision_link(
            directory,
            body,
            target,
            &SecretKey::generate(),
            Instant::now(),
            true,
        )
        .await
    }
    /// Same native helper principal, independently signed physical executor and
    /// stores. Sharing the monotonic origin avoids widening deadline tolerance.
    pub async fn provision_child(
        &self,
        directory: &Path,
        body: &str,
        target: &str,
    ) -> Result<Self> {
        ensure!(self.current(), "helper authority expired");
        Self::provision_link(
            directory,
            body,
            target,
            &self.executor_key,
            self.start,
            false,
        )
        .await
    }
    async fn provision_link(
        directory: &Path,
        body: &str,
        target: &str,
        origin_key: &SecretKey,
        start: Instant,
        commands: bool,
    ) -> Result<Self> {
        ensure!(
            body.starts_with("h_") && !target.is_empty(),
            "invalid body binding"
        );
        let mut dir = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            dir.mode(0o700);
        }
        dir.create(directory)?;
        let expires = unix().context("wall clock unavailable")? + LIFETIME.as_secs();
        let a = Seat::new(&directory.join("origin.db"), origin_key, expires)?;
        let executor_key = SecretKey::generate();
        let b = Seat::new(&directory.join("executor.db"), &executor_key, expires)?;
        let bind = || async {
            Ok::<_, anyhow::Error>(
                Endpoint::builder(presets::Minimal)
                    .clear_ip_transports()
                    .alpns(vec![PEERING_ALPN.to_vec()])
                    .bind_addr(SocketAddr::from(([127, 0, 0, 1], 0)))?
                    .bind()
                    .await?,
            )
        };
        let ea = bind().await?;
        let eb = bind().await?;
        for endpoint in [&ea, &eb] {
            ensure!(
                !endpoint.bound_sockets().is_empty()
                    && endpoint
                        .bound_sockets()
                        .iter()
                        .all(|s| s.ip().is_loopback()),
                "local router attempted a non-loopback binding"
            );
        }
        // Endpoints have no discovery/relay configuration, and only loopback
        // addresses are advertised. Pins authorize only these generated peers.
        let ha = format!("hub:{}", ea.id());
        let hb = format!("hub:{}", eb.id());
        let random_id = || hex::encode(SecretKey::generate().public().as_bytes());
        let household = random_id()[..32].to_owned();
        let actor_a = random_id();
        let actor_b = random_id();
        let live = Arc::new(AtomicBool::new(true));
        let make_link =
            |role, local: &str, remote: &str, send: &str, recv: &str, w: &Witness| WorkLink {
                role,
                household: household.clone(),
                local_router: local.into(),
                remote_router: remote.into(),
                origin: a.consumer.target.clone(),
                owner: a.consumer.target.clone(),
                executor: b.consumer.target.clone(),
                send_actor: send.into(),
                recv_actor: recv.into(),
                send_ticket: None,
                recv_ticket: None,
                private: None,
                clock_offset: 0,
                witness: WitnessPin::of(w),
            };
        let la = make_link(WorkRole::Origin, &ha, &hb, &actor_a, &actor_b, &a.consumer);
        let lb = make_link(
            WorkRole::Executor,
            &hb,
            &ha,
            &actor_b,
            &actor_a,
            &b.consumer,
        );
        let now = WorkClock {
            unix_s: unix(),
            logical_us: Some(1),
        };
        for (seat, link, remote_actor) in [(&a, &la, &actor_b), (&b, &lb, &actor_a)] {
            let mut store = seat
                .store
                .lock()
                .map_err(|_| anyhow::anyhow!("poisoned store"))?;
            native(store.peering_pin_link(&PeerLinkPin {
                household: household.clone(),
                local_router: link.local_router.clone(),
                remote_router: link.remote_router.clone(),
                attending: ha.clone(),
            }))?;
            for cap in CAPS {
                let (sender, receiver, origin, receiver_target) = if cap == "intent.report" {
                    (&hb, &ha, &b.consumer.target, &a.consumer.target)
                } else {
                    (&ha, &hb, &a.consumer.target, &b.consumer.target)
                };
                native(store.peering_pin_route(&PeerRoutePin {
                    household: household.clone(),
                    sender: sender.clone(),
                    receiver: receiver.clone(),
                    origin: origin.clone(),
                    target: receiver_target.clone(),
                    capability: cap.into(),
                }))?;
                let inbound_origin = if cap == "intent.report" {
                    &b.consumer.target
                } else {
                    &a.consumer.target
                };
                native(store.peering_pin_origin_binding(&OriginBinding {
                    sender: link.remote_router.clone(),
                    origin: inbound_origin.clone(),
                    actor: remote_actor.clone(),
                    ticket: None,
                }))?;
                for layer in AuthorityLayer::ALL {
                    native(store.peering_set_layer_grant(layer, cap, true))?;
                }
            }
            native(store.work_router_pin_link(link))?;
            native(craftmax_minecraft_surface::register_helper(
                &mut store,
                link,
                &seat.registrar,
                &seat.consumer,
                body,
                target,
                commands,
                &now,
            ))?;
        }
        let router = |ep: &Endpoint, seat: &Seat| {
            let flag = live.clone();
            Arc::new(PeeringRouter::new(
                ep.id(),
                seat.store.clone(),
                Arc::new(move || Some(start.elapsed().as_micros() as u64 + 1)),
                Arc::new(move || flag.load(Ordering::SeqCst) && start.elapsed() < LIFETIME),
                PeeringLimits::default(),
            ))
        };
        let (ra, rb) = (router(&ea, &a), router(&eb, &b));
        let address = EndpointAddr::new(eb.id()).with_ip_addr(
            eb.bound_sockets()
                .into_iter()
                .find(|socket| socket.ip().is_loopback() && socket.is_ipv4())
                .context("no IPv4 loopback socket")?,
        );
        // Drive both handshakes in one bounded future. No detached accept task
        // can retain an endpoint if connect/accept times out or errors.
        let (connection_a, connection_b) = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::try_join!(
                async {
                    ea.connect(address, PEERING_ALPN)
                        .await
                        .map_err(anyhow::Error::from)
                },
                async {
                    eb.accept()
                        .await
                        .context("listener closed")?
                        .await
                        .map_err(anyhow::Error::from)
                }
            )
        })
        .await??;
        let sa = PeeringSession::new(connection_a, ea.id())?;
        let sb = PeeringSession::new(connection_b, eb.id())?;
        let tasks = vec![
            tokio::spawn({
                let s = sa.clone();
                async move {
                    let _ = s.serve(ra as Arc<dyn PeeringHandler>).await;
                }
            }),
            tokio::spawn({
                let s = sb.clone();
                async move {
                    let _ = s.serve(rb as Arc<dyn PeeringHandler>).await;
                }
            }),
        ];
        // All following failure paths drop sessions/endpoints and abort servers.
        let this = Self {
            origin: a,
            executor: b,
            executor_key,
            origin_link: la,
            executor_link: lb,
            origin_endpoint: ea,
            executor_endpoint: eb,
            origin_session: sa,
            executor_session: sb,
            tasks,
            live,
            start,
            expires,
            pending: BTreeMap::new(),
            used: 0,
            closed: false,
            #[cfg(test)]
            dispatch_delay: Duration::ZERO,
        };
        for (s, from, to, corr) in [
            (&this.origin_session, &ha, &hb, "81".repeat(16)),
            (&this.executor_session, &hb, &ha, "82".repeat(16)),
        ] {
            let reply=tokio::time::timeout(Duration::from_secs(5),s.enroll(json!({"method":"peer.enroll","correlation_id":corr,
                "household":household,"sender":from,"receiver":to,"attending":ha,"offer":{"versions":["0.1"]}}))).await??;
            ensure!(
                reply["method"] == "peer.enrolled",
                "peering enrollment refused"
            );
        }
        Ok(this)
    }
    #[cfg(test)]
    pub(super) fn hold_dispatch(&mut self, delay: Duration) {
        self.dispatch_delay = delay;
    }
    pub fn owner(&self) -> &str {
        &self.origin.consumer.target
    }
    pub fn executor(&self) -> &str {
        &self.executor.consumer.target
    }
    pub fn logical_time(&self) -> u64 {
        self.start
            .elapsed()
            .as_micros()
            .min((1u64 << 53) as u128 - 2) as u64
            + 1
    }
    pub fn pending_expired(&self) -> bool {
        let now = self.logical_time();
        self.pending
            .values()
            .any(|r| r["deadline"].as_u64().is_none_or(|d| now >= d))
    }
    pub fn current(&self) -> bool {
        self.live.load(Ordering::SeqCst)
            && self.start.elapsed() < LIFETIME
            && unix().is_some_and(|n| n < self.expires)
    }
    fn clock(&self) -> WorkClock {
        WorkClock {
            unix_s: unix(),
            logical_us: Some(self.logical_time()),
        }
    }
    fn context(&self) -> drive::DriveContext {
        let live = self.live.clone();
        let start = self.start;
        let expires = self.expires;
        drive::DriveContext {
            authority_current: Arc::new(move || {
                live.load(Ordering::SeqCst)
                    && start.elapsed() < LIFETIME
                    && unix().is_some_and(|n| n < expires)
            }),
            clock: Arc::new(move || WorkClock {
                unix_s: unix(),
                logical_us: Some(start.elapsed().as_micros() as u64 + 1),
            }),
            receiver_clock_offset: Some(0),
        }
    }
    async fn dispatch(&self, origin: bool, id: &str, kind: MsgKind) -> Result<()> {
        let (store, session, role) = if origin {
            (&self.origin.store, &self.origin_session, WorkRole::Origin)
        } else {
            (
                &self.executor.store,
                &self.executor_session,
                WorkRole::Executor,
            )
        };
        let result = tokio::time::timeout(Duration::from_secs(5), async {
            // Hold a genuinely admitted native delivery, inside its existing
            // five-second timeout. No mock assignment/report or guest engine.
            #[cfg(test)]
            tokio::time::sleep(self.dispatch_delay).await;
            drive::dispatch(store, session, &self.context(), role, id, kind).await
        })
        .await?;
        let disposition = native(result)?;
        ensure!(
            disposition.as_deref() == Some("accepted"),
            "native delivery not accepted: {disposition:?}"
        );
        Ok(())
    }
    // These wrappers are used only after private parent authentication or a
    // committed guest effect. Keep admission, delivery guards, five-second
    // dispatch bounds and original absolute request deadlines authoritative.
    fn wait_deadline(&self, tuple: &Value) -> Result<u64> {
        let deadline = tuple["deadline"].as_u64().context("native deadline")?;
        Ok(self
            .pending
            .values()
            .filter_map(|r| r["deadline"].as_u64())
            .fold(deadline, u64::min))
    }
    pub async fn assign_live(
        &mut self,
        guest: &mut super::HelperGuest,
        request: &Value,
    ) -> Result<Value> {
        let deadline = self.wait_deadline(request)?;
        let context = self.context();
        let guard = DeliveryGuard(self.live.clone(), true);
        let result = guest
            .native_wait(context, deadline, self.assign(request))
            .await?;
        guard.commit();
        Ok(result)
    }
    pub async fn cancel_live(
        &mut self,
        guest: &mut super::HelperGuest,
        cancel: &Value,
    ) -> Result<Value> {
        let deadline = self.wait_deadline(cancel)?;
        let context = self.context();
        let guard = DeliveryGuard(self.live.clone(), true);
        let result = guest
            .native_wait(context, deadline, self.cancel(cancel))
            .await?;
        guard.commit();
        Ok(result)
    }
    pub async fn complete_live(
        &mut self,
        guest: &mut super::HelperGuest,
        report: &Value,
    ) -> Result<Value> {
        let deadline = self.wait_deadline(report)?;
        let context = self.context();
        let guard = DeliveryGuard(self.live.clone(), true);
        let result = guest
            .native_wait(context, deadline, self.complete(report))
            .await?;
        guard.commit();
        Ok(result)
    }
    /// Guest output is only a proposal. Return bytes only after both native
    /// durable routers admitted, delivered and released the exact assignment.
    /// Any post-admission failure permanently closes this installation.
    pub async fn assign(&mut self, request: &Value) -> Result<Value> {
        ensure!(self.current(), "router closed/expired");
        // Normal work cannot consume emergency Stop slots. The command seat
        // reserves one per selected body (at most three); each physical route
        // reserves one. Native catalog/tuple admission remains authoritative.
        let stop_body = |r: &Value| -> Option<String> {
            if r["kind"] == "minecraft.helper.command" && r["payload"]["command"] == "stop" {
                r["payload"]["body"].as_str().map(str::to_owned)
            } else if r["kind"] == "minecraft.helper.act" && r["payload"]["op"] == "mc.stop" {
                r["body"].as_str().map(str::to_owned)
            } else {
                None
            }
        };
        let emergency = stop_body(request);
        let reserved = emergency.as_ref().is_some_and(|body| {
            !self
                .pending
                .values()
                .any(|r| stop_body(r).as_ref() == Some(body))
                && self.pending.len() < 11
        });
        ensure!(
            self.used < 4096 && (self.pending.len() < 8 || reserved),
            "router capacity exhausted"
        );
        let now = self.clock();
        let id = request["request"]
            .as_str()
            .context("missing request")?
            .to_owned();
        ensure!(!self.pending.contains_key(&id), "request already pending");
        native(self.origin.store.lock().unwrap().work_router_admit_request(
            &self.origin.consumer,
            request,
            &now,
        ))?;
        self.used += 1;
        self.pending.insert(id.clone(), request.clone());
        let guard = DeliveryGuard(self.live.clone(), true);
        let assigned = self.assign_inner(&id).await?;
        guard.commit();
        Ok(assigned)
    }
    async fn assign_inner(&self, id: &str) -> Result<Value> {
        self.dispatch(true, id, MsgKind::Request).await?;
        ensure!(
            native(
                self.executor
                    .store
                    .lock()
                    .unwrap()
                    .work_router_ingest_inbox(self.current())
            )? == Ingested::Request(id.into()),
            "wrong inbox request"
        );
        native(craftmax_minecraft_surface::assign(
            &mut self.executor.store.lock().unwrap(),
            &self.executor.consumer,
            id,
            self.current(),
            || self.clock(),
        ))
    }
    /// Accept only a matching terminal result from the private owned actuator.
    /// Success is never synthesized here; the Surface must have a Paper receipt.
    pub async fn complete(&mut self, report: &Value) -> Result<Value> {
        ensure!(self.current(), "router closed/expired");
        let id = report["request"]
            .as_str()
            .context("missing report id")?
            .to_owned();
        let original = self.pending.get(&id).context("no pending assignment")?;
        for field in [
            "request", "owner", "executor", "turn", "call", "epoch", "deadline",
        ] {
            ensure!(report[field] == original[field], "report tuple mismatch");
        }
        let guard = DeliveryGuard(self.live.clone(), true);
        self.complete_inner(&id, report).await?;
        let released = native(self.origin.store.lock().unwrap().work_router_take_report(
            &self.origin.consumer,
            &id,
            self.current(),
            &self.clock(),
        ))?;
        self.pending.remove(&id);
        guard.commit();
        Ok(released)
    }
    pub async fn cancel(&mut self, cancel: &Value) -> Result<Value> {
        ensure!(self.current(), "router closed/expired");
        let id = cancel["request"].as_str().context("cancel request")?;
        let original = self.pending.get(id).context("no pending child")?;
        for field in [
            "request", "owner", "executor", "turn", "call", "epoch", "deadline",
        ] {
            ensure!(cancel[field] == original[field], "cancel tuple mismatch");
        }
        let guard = DeliveryGuard(self.live.clone(), true);
        native(self.origin.store.lock().unwrap().work_router_cancel(
            &self.origin.consumer,
            cancel,
            &self.clock(),
        ))?;
        self.dispatch(true, id, MsgKind::Cancel).await?;
        ensure!(
            native(
                self.executor
                    .store
                    .lock()
                    .unwrap()
                    .work_router_ingest_inbox(self.current())
            )? == Ingested::Cancel(id.into()),
            "wrong cancel inbox"
        );
        self.pending.remove(id);
        guard.commit();
        Ok(cancel.clone())
    }
    async fn complete_inner(&self, id: &str, report: &Value) -> Result<()> {
        native(craftmax_minecraft_surface::complete(
            &mut self.executor.store.lock().unwrap(),
            &self.executor.consumer,
            report,
            &self.clock(),
        ))?;
        self.dispatch(false, id, MsgKind::Report).await?;
        ensure!(
            matches!(
                native(
                    self.origin
                        .store
                        .lock()
                        .unwrap()
                        .work_router_ingest_inbox(self.current())
                )?,
                Ingested::Report { terminal: true, request } if request == id
            ),
            "nonterminal report"
        );
        Ok(())
    }
    /// Immediate synchronous dispatch fence, callable before killing the owned
    /// actuator. Keeps uncertain effects in the native ledger, never replays.
    pub fn fence(&self) {
        self.live.store(false, Ordering::SeqCst);
    }
    /// Parent FIRST fences/reaps its actuator; then cancellation is durably
    /// recorded and exact links are revoked. No false physical-stop assertion.
    pub async fn close(&mut self) -> Result<()> {
        self.fence();
        if self.closed {
            return Ok(());
        }
        let now = self.clock();
        let mut error = None;
        for request in self.pending.values() {
            let cancel: Value = [
                "request", "owner", "executor", "turn", "call", "epoch", "deadline",
            ]
            .iter()
            .map(|k| ((*k).to_string(), request[*k].clone()))
            .collect::<serde_json::Map<_, _>>()
            .into();
            if let Err(e) = native(self.origin.store.lock().unwrap().work_router_cancel(
                &self.origin.consumer,
                &cancel,
                &now,
            )) {
                error = Some(e);
            }
        }
        for (seat, link) in [
            (&self.origin, &self.origin_link),
            (&self.executor, &self.executor_link),
        ] {
            if let Err(e) = native(seat.store.lock().unwrap().work_router_revoke_link(link)) {
                error = Some(e);
            }
        }
        for task in &self.tasks {
            task.abort();
        }
        self.origin_endpoint.close().await;
        self.executor_endpoint.close().await;
        if let Some(e) = error {
            return Err(e);
        }
        self.closed = true;
        Ok(())
    }
}
impl Drop for LocalRouter {
    fn drop(&mut self) {
        self.fence();
        for task in &self.tasks {
            task.abort();
        }
    }
}
