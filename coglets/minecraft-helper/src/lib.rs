//! Product-only ABI 1.0 helper. Trusted host authentication and runtime grants
//! remain mandatory; a payload principal or a memory provenance is not authority.
use coglet_fast_loop::{Budget, Command, Controller, Exhausted, FastLoop};
use coglet_guest_rust::{Action, Context, Event, Host, HostError, coglet};
use coglet_memory::index::{INDEX_VERSION, Index, IndexedRecord, Origin, Provenance};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub const CONFIG: &str = "/code/helper.json";
pub const STATE: &str = "/data/helper-state.json";
pub const MEMORY: &str = "/data/memory-state.json";
pub const CATALOG: &[u8] = include_bytes!("../helper.catalog.v1.json");
pub const PIN: &str = include_str!("../helper.catalog.v1.sha256");
const TUPLE: [&str; 7] = [
    "request", "owner", "executor", "turn", "call", "epoch", "deadline",
];
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Body {
    pub body: String,
    pub target: String,
    pub actuator: String,
    pub class: String,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub command_body: String,
    pub command_target: String,
    pub owner: String,
    pub executor: String,
    pub router: String,
    pub player: String,
    pub bodies: Vec<Body>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Job {
    parent: Value,
    correlation: String,
    steps: Vec<Value>,
    cursor: usize,
    child: Option<Value>,
    last_receipt: Option<String>,
}
#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct State {
    config: Option<Config>,
    seen: Vec<String>,
    jobs: Vec<Job>,
    fenced: bool,
}
fn hex(s: &str, n: usize) -> bool {
    s.len() == n
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn principal(s: &str, prefix: &str) -> bool {
    s.strip_prefix(prefix).is_some_and(|s| hex(s, 64))
}
fn valid(c: &Config) -> bool {
    c.command_body.starts_with("h_")
        && c.command_body.len() <= 128
        && !c.command_target.is_empty()
        && c.command_target.len() <= 128
        && principal(&c.owner, "coglet:")
        && principal(&c.executor, "coglet:")
        && c.owner != c.executor
        && principal(&c.router, "surface:")
        && c.player.starts_with("p_")
        && c.player.len() <= 128
        && !c.bodies.is_empty()
        && c.bodies.len() <= 3
        && c.bodies.iter().all(|b| {
            b.body.starts_with("h_")
                && b.body.len() <= 128
                && !b.target.is_empty()
                && b.target.len() <= 128
                && principal(&b.actuator, "coglet:")
                && b.actuator != c.executor
                && ["allay", "golem"].contains(&b.class.as_str())
        })
        && c.bodies.iter().enumerate().all(|(i, b)| {
            c.bodies[..i]
                .iter()
                .all(|a| a.body != b.body && a.actuator != b.actuator)
        })
}
fn decode<T: for<'a> Deserialize<'a>>(raw: &[u8], limit: usize) -> Result<T, HostError> {
    if raw.len() > limit {
        return Err(HostError::ResourceExhausted);
    }
    serde_json::from_slice(raw).map_err(|_| HostError::InvalidArgument)
}
fn cbor(v: &Value) -> Result<coglet_types::Value, HostError> {
    use coglet_types::Value as C;
    Ok(match v {
        Value::Null => C::Null,
        Value::Bool(b) => C::Bool(*b),
        Value::String(s) => C::Text(s.clone()),
        Value::Number(n) => {
            if let Some(u) = n.as_u64() {
                C::Integer(u.into())
            } else if let Some(i) = n.as_i64() {
                C::Integer(i.into())
            } else {
                return Err(HostError::InvalidArgument);
            }
        }
        Value::Array(a) => C::Array(a.iter().map(cbor).collect::<Result<_, _>>()?),
        Value::Object(m) => C::Map(
            m.iter()
                .map(|(k, v)| Ok((C::Text(k.clone()), cbor(v)?)))
                .collect::<Result<_, HostError>>()?,
        ),
    })
}
fn from_cbor(v: &coglet_types::Value) -> Result<Value, HostError> {
    use coglet_types::Value as C;
    Ok(match v {
        C::Null => Value::Null,
        C::Bool(b) => json!(b),
        C::Text(s) => json!(s),
        C::Integer(n) => {
            let n = i128::from(*n);
            if let Ok(u) = u64::try_from(n) {
                json!(u)
            } else {
                json!(i64::try_from(n).map_err(|_| HostError::InvalidArgument)?)
            }
        }
        C::Array(a) => Value::Array(a.iter().map(from_cbor).collect::<Result<_, _>>()?),
        C::Map(m) => Value::Object(
            m.iter()
                .map(|(k, v)| {
                    Ok((
                        k.as_text().ok_or(HostError::InvalidArgument)?.into(),
                        from_cbor(v)?,
                    ))
                })
                .collect::<Result<_, HostError>>()?,
        ),
        _ => return Err(HostError::InvalidArgument),
    })
}
fn event_json(e: &Event) -> Result<Value, HostError> {
    Ok(Value::Object(
        e.payload
            .iter()
            .map(|(k, v)| Ok((k.clone(), from_cbor(v)?)))
            .collect::<Result<_, HostError>>()?,
    ))
}
fn emit<H: Host>(
    ctx: &mut Context<'_, H>,
    c: &Config,
    cap: &str,
    args: Value,
    corr: &str,
    deadline: u64,
) -> Result<(), HostError> {
    if ctx.logical_time >= deadline {
        return Ok(());
    }
    let coglet_types::Value::Map(m) = cbor(&args)? else {
        return Err(HostError::InvalidArgument);
    };
    let args = m
        .into_iter()
        .map(|(k, v)| Ok((k.as_text().ok_or(HostError::InvalidArgument)?.into(), v)))
        .collect::<Result<BTreeMap<_, _>, HostError>>()?;
    let id = ctx.next_id()?;
    ctx.emit(&Action {
        id,
        coglet: c.executor.clone(),
        capability: cap.into(),
        args,
        deadline,
        correlation_id: corr.into(),
    })
}
// FastLoop is deliberately model-free: reviewed finite skills need no inference.
// One bounded dispatch per tick; a slow child report never blocks another command.
struct Dispatch;
impl Controller for Dispatch {
    type Plan = Value;
    type Obs = Value;
    fn observation_kind(&self) -> &str {
        "helper.authorized_dispatch"
    }
    fn parse_observation(&self, v: &Value) -> Option<Value> {
        Some(v.clone())
    }
    fn is_terminal(&self, _: &Value) -> bool {
        false
    }
    fn decide(
        &self,
        v: &Value,
        _: Option<&mut Value>,
        b: &mut Budget,
    ) -> Result<Option<Command>, Exhausted> {
        b.charge(1)?;
        Ok(Some(Command {
            capability: "intent.request".into(),
            args: v.as_object().unwrap().clone(),
        }))
    }
    fn fallback(&self, _: &Value) -> Option<Command> {
        None
    }
    fn wants_plan(&self, _: &Value, _: Option<&Value>) -> bool {
        false
    }
    fn plan_request(&self, _: &Value) -> serde_json::Map<String, Value> {
        Default::default()
    }
    fn parse_plan(&self, _: &Value) -> Option<Value> {
        None
    }
    fn plan_finished(&self, _: &Value, _: &Value) -> bool {
        false
    }
}
fn act(op: &str, args: Value) -> Value {
    json!({"kind":"minecraft.helper.act","payload":{"op":op,"args":args}})
}
fn query(what: &str) -> Value {
    json!({"kind":"minecraft.helper.query","payload":{"what":what}})
}
fn plan(payload: &Value, c: &Config) -> Option<Vec<Value>> {
    let cmd = payload["command"].as_str()?;
    let at = &payload["at"];
    let mut out = Vec::new();
    match cmd {
        "follow" => out.push(act(
            "mc.follow",
            json!({"player":c.player,"dist":3,"seconds":60}),
        )),
        "stop" => out.push(act("mc.stop", json!({}))),
        "come here" => out.push(act("mc.goto", at.clone())),
        "status" => out.push(query("inventory")),
        "menu" => {}
        "gather-wood" => {
            out.push(act(
                "mc.goto",
                // Two blocks clear the 1.4-wide Golem's trunk collision.
                json!({"x":at["x"].as_i64()?+2,"y":at["y"],"z":at["z"]}),
            ));
            for dy in (0..3).rev() {
                out.push(act(
                    "mc.dig",
                    json!({"x":at["x"],"y":at["y"].as_i64()?+dy,"z":at["z"]}),
                ));
            }
            out.push(query("inventory"));
        }
        "scout-stash" => {
            out.push(act("mc.goto", at.clone()));
            out.push(query("nearest_blocks"));
            out.push(query("inventory"));
        }
        "build-shelter" => {
            // Supported site and stock are prerequisites; ordinary Paper receipts
            // refuse protected, obstructed or unsupported placements. No bypass.
            let (x, y, z) = (at["x"].as_i64()?, at["y"].as_i64()?, at["z"].as_i64()?);
            // Build from external stances: the 1.4-wide Golem must never
            // occupy the one-block interior while its walls are being closed.
            for dz in 0..3 {
                out.push(act("mc.goto", json!({"x":x-2,"y":y,"z":z+dz+1})));
                for dy in 0..3 {
                    out.push(act(
                        "mc.place",
                        json!({"block":payload["block"],"x":x,"y":y+dy,"z":z+dz}),
                    ));
                }
            }
            // Centre roof is placed before the right roof can occlude it.
            for (sx, sz) in [(x - 2, z - 2), (x + 1, z - 2)] {
                out.push(act("mc.goto", json!({"x":sx,"y":y,"z":sz})));
            }
            out.push(act(
                "mc.place",
                json!({"block":payload["block"],"x":x+1,"y":y+2,"z":z}),
            ));
            for (sx, sz) in [(x + 4, z - 2), (x + 4, z + 1)] {
                out.push(act("mc.goto", json!({"x":sx,"y":y,"z":sz})));
            }
            out.push(act(
                "mc.place",
                json!({"block":payload["block"],"x":x+1,"y":y+2,"z":z+1}),
            ));
            for dy in 0..2 {
                out.push(act(
                    "mc.place",
                    json!({"block":payload["block"],"x":x+1,"y":y+dy,"z":z+2}),
                ));
            }
            for dz in 0..3 {
                out.push(act("mc.goto", json!({"x":x+4,"y":y,"z":z+dz+1})));
                for dy in 0..3 {
                    out.push(act(
                        "mc.place",
                        json!({"block":payload["block"],"x":x+2,"y":y+dy,"z":z+dz}),
                    ));
                }
            }
            for (sx, sz) in [(x + 4, z + 4), (x + 1, z + 4)] {
                out.push(act("mc.goto", json!({"x":sx,"y":y,"z":sz})));
            }
            out.push(act(
                "mc.place",
                json!({"block":payload["block"],"x":x+1,"y":y+2,"z":z+2}),
            ));
        }
        _ => return None,
    }
    // Allays fly at the work's upper level: their low eye would otherwise
    // raycast through the already-built lower wall/log instead of the target.
    if ["build-shelter", "gather-wood"].contains(&cmd)
        && c.bodies
            .iter()
            .any(|b| payload["body"] == b.body && b.class == "allay")
    {
        for step in &mut out {
            if step["payload"]["op"] == "mc.goto" {
                let y = step["payload"]["args"]["y"].as_i64()?;
                step["payload"]["args"]["y"] = json!(y + 2);
            }
        }
    }
    Some(out)
}
fn body<'a>(c: &'a Config, p: &Value) -> Option<&'a Body> {
    c.bodies.iter().find(|b| p["payload"]["body"] == b.body)
}
fn tuple(p: &Value) -> Value {
    Value::Object(TUPLE.iter().map(|k| ((*k).into(), p[*k].clone())).collect())
}
fn schema(p: &Value) -> bool {
    let hash = format!("{:x}", Sha256::digest(CATALOG));
    let catalog: Value = serde_json::from_slice(CATALOG).unwrap();
    hash == PIN.trim()
        && cbor(p).is_ok_and(|v| {
            coglet_types::validate_with_schema(&catalog["rules"].to_string(), "intent-request", &v)
                .is_ok()
        })
}
fn assignment(e: &Event, c: &Config, now: u64) -> Option<Value> {
    let p = event_json(e).ok()?;
    (e.kind == "intent.assign"
        && e.source == c.router
        && hex(&e.correlation_id, 32)
        && p["owner"] == c.owner
        && p["executor"] == c.executor
        && p["catalog"] == PIN.trim()
        && p["kind"] == "minecraft.helper.command"
        && p["body"] == c.command_body
        && p["target"] == c.command_target
        && body(c, &p).is_some()
        && p["deadline"]
            .as_u64()
            .is_some_and(|d| d > now && d - now <= 300_000_000)
        && schema(&p))
    .then_some(p)
}
fn finish<H: Host>(
    ctx: &mut Context<'_, H>,
    c: &Config,
    j: &Job,
    success: bool,
) -> Result<(), HostError> {
    let mut r = tuple(&j.parent);
    r["status"] = json!(if success { "succeeded" } else { "failed" });
    let mut summary = json!({"command":j.parent["payload"]["command"],"body":j.parent["payload"]["body"],"confirmed_steps":j.cursor,"last_receipt":j.last_receipt,
        "menu":if j.parent["payload"]["command"]=="menu" {json!(["follow","stop","come here","status","build-shelter","gather-wood","scout-stash"])} else {Value::Null}});
    if summary.to_string().len() > 4096 {
        summary["last_receipt"] = Value::Null;
        summary["receipt_truncated"] = json!(true);
    }
    r["summary"] = json!(summary.to_string());
    if !success {
        r["error"] = json!({"code":"unavailable","message":"Child failed, cancelled, or effect unknown","retryable":false});
    }
    emit(
        ctx,
        c,
        "intent.complete",
        r,
        &j.correlation,
        j.parent["deadline"].as_u64().unwrap(),
    )?;
    Ok(())
}
fn dispatch<H: Host>(ctx: &mut Context<'_, H>, c: &Config, j: &mut Job) -> Result<(), HostError> {
    let b = body(c, &j.parent).ok_or(HostError::PermissionDenied)?;
    let id = ctx.next_id()?;
    let mut r = tuple(&j.parent);
    r["request"] = json!(id);
    r["call"] = json!(ctx.next_id()?);
    r["owner"] = json!(c.executor);
    r["executor"] = json!(b.actuator);
    r["catalog"] = json!(PIN.trim());
    r["body"] = json!(b.body);
    r["target"] = json!(b.target);
    r["kind"] = j.steps[j.cursor]["kind"].clone();
    r["payload"] = j.steps[j.cursor]["payload"].clone();
    if !schema(&r) {
        return Err(HostError::InvalidArgument);
    }
    let remaining = r["deadline"].as_u64().unwrap() - ctx.logical_time;
    let fl = FastLoop::new(
        Dispatch,
        coglet_fast_loop::Config {
            coglet: c.executor.clone(),
            llm_sender: c.router.clone(),
            route: "unused".into(),
            tick_budget: 1,
            plan_ttl_ticks: 1,
            plan_timeout_ticks: 1,
            backoff_ticks: 0,
            action_deadline_us: remaining,
            state_path: "/data/dispatch.json".into(),
        },
    );
    let mut e = Event {
        kind: "helper.authorized_dispatch".into(),
        source: c.router.clone(),
        seq: 1,
        logical_time: ctx.logical_time,
        correlation_id: j.correlation.clone(),
        payload: Default::default(),
    };
    let coglet_types::Value::Map(m) = cbor(&r)? else {
        unreachable!()
    };
    e.payload = m
        .into_iter()
        .map(|(k, v)| (k.as_text().unwrap().into(), v))
        .collect();
    fl.wake(ctx, &[e])?;
    j.child = Some(r);
    Ok(())
}
fn remember<H: Host>(ctx: &mut Context<'_, H>, c: &Config, j: &Job) -> Result<(), HostError> {
    let mut index = load_memory(ctx, c)?;
    let record = IndexedRecord {
        id: format!("job:{}", j.parent["request"].as_str().unwrap()),
        text: format!(
            "Completed {} on {}",
            j.parent["payload"]["command"].as_str().unwrap(),
            j.parent["payload"]["body"].as_str().unwrap()
        ),
        revision: 1,
        provenance: Provenance {
            origin: Origin::Local,
            source_id: c.router.clone(),
            source_generation: 1,
            owner_principal: c.owner.clone(),
            scope: "minecraft:helper".into(),
        },
    };
    index
        .write_local(record, None)
        .map_err(|_| HostError::ResourceExhausted)?;
    ctx.write_file(
        MEMORY,
        &index.encode().map_err(|_| HostError::InvalidArgument)?,
    )
}
fn load_memory<H: Host>(ctx: &mut Context<'_, H>, c: &Config) -> Result<Index, HostError> {
    let Some(raw) = ctx.read_file(MEMORY)? else {
        return Index::build(INDEX_VERSION, vec![]).map_err(|_| HostError::InvalidArgument);
    };
    let index = Index::decode(&raw).map_err(|_| HostError::InvalidArgument)?;
    // Reject an accidentally shared/restored volume BEFORE query, ranking or writes.
    let v: Value = decode(&raw, 1024 * 1024)?;
    if v["records"].as_array().unwrap().iter().any(|r| {
        r["provenance"]["owner_principal"] != c.owner
            || r["provenance"]["scope"] != "minecraft:helper"
    }) {
        return Err(HostError::PermissionDenied);
    }
    Ok(index)
}
/// Runtime transactions commit file writes + staged actions atomically. Host
/// revocation must cancel child links and invalidate adapter sessions separately.
pub fn wake<H: Host>(ctx: &mut Context<'_, H>, events: &[Event]) -> Result<(), HostError> {
    let mut s: State = match ctx.read_file(STATE)? {
        Some(r) => decode(&r, 256 * 1024)?,
        None => State::default(),
    };
    let Some(raw) = ctx.read_file(CONFIG)? else {
        if s.config.is_some() {
            s.fenced = true;
            s.jobs.clear();
            ctx.write_file(STATE, &serde_json::to_vec(&s).unwrap())?;
        }
        return Ok(());
    };
    let c: Config = decode(&raw, 4096)?;
    if !valid(&c) {
        return Err(HostError::InvalidArgument);
    }
    if s.fenced || s.config.as_ref().is_some_and(|old| old != &c) {
        return Err(HostError::PermissionDenied);
    }
    s.config = Some(c.clone());
    load_memory(ctx, &c)?;
    if s.seen.len() > 128 || s.jobs.len() > 19 {
        return Err(HostError::ResourceExhausted);
    }
    s.jobs
        .retain(|j| j.parent["deadline"].as_u64().unwrap_or(0) > ctx.logical_time);
    for e in events {
        if e.source != c.router {
            continue;
        }
        let p = event_json(e)?;
        if e.kind == "intent.cancel" {
            if let Some(i) = s.jobs.iter().position(|j| tuple(&j.parent) == p) {
                let j = s.jobs.remove(i);
                if let Some(child) = &j.child {
                    emit(
                        ctx,
                        &c,
                        "intent.cancel",
                        tuple(child),
                        &j.correlation,
                        child["deadline"].as_u64().unwrap(),
                    )?;
                }
            }
            continue;
        }
        if e.kind == "intent.report" {
            let Some(i) = s.jobs.iter().position(|j| {
                j.child.as_ref().is_some_and(|r| tuple(r) == tuple(&p))
                    && j.correlation == e.correlation_id
            }) else {
                continue;
            };
            let rules: Value = serde_json::from_slice(CATALOG).unwrap();
            if !cbor(&p).is_ok_and(|v| {
                coglet_types::validate_with_schema(&rules["rules"].to_string(), "intent-report", &v)
                    .is_ok()
            }) {
                continue;
            }
            if p["status"] == "working" {
                continue;
            }
            let mut j = s.jobs.remove(i);
            j.last_receipt = p["summary"]
                .as_str()
                .filter(|s| s.len() <= 2048)
                .map(str::to_owned);
            if p["status"] != "succeeded" {
                finish(ctx, &c, &j, false)?;
                continue;
            }
            j.cursor += 1;
            j.child = None;
            if j.cursor == j.steps.len() {
                if j.parent["payload"]["command"] != "stop" {
                    remember(ctx, &c, &j)?;
                }
                finish(ctx, &c, &j, true)?;
            } else {
                dispatch(ctx, &c, &mut j)?;
                s.jobs.push(j);
            }
            continue;
        }
        let Some(p) = assignment(e, &c, ctx.logical_time) else {
            continue;
        };
        let id = p["request"].as_str().unwrap().to_owned();
        if s.seen.contains(&id) {
            continue;
        }
        if s.seen.len() < 128 {
            s.seen.push(id);
        } else if p["payload"]["command"] != "stop" {
            // Saturation is fail-closed for new motion, but cannot swallow a
            // later Stop in the same wake. No ID eviction/re-admission.
            let rejected = Job {
                parent: p,
                correlation: e.correlation_id.clone(),
                steps: vec![],
                cursor: 0,
                child: None,
                last_receipt: None,
            };
            finish(ctx, &c, &rejected, false)?;
            continue;
        }
        // At saturation only idempotent physical Stop can bypass the replay
        // table: no new motion can ever be admitted in this data generation.
        let steps = plan(&p["payload"], &c).ok_or(HostError::InvalidArgument)?;
        let mut j = Job {
            parent: p,
            correlation: e.correlation_id.clone(),
            steps,
            cursor: 0,
            child: None,
            last_receipt: None,
        };
        // Validate every derived coordinate before staging the first child.
        // A bad site fails only this parent, never rolls back a later Stop.
        let route = body(&c, &j.parent).ok_or(HostError::PermissionDenied)?;
        let supported = j.steps.iter().all(|step| {
            let mut r = j.parent.clone();
            r["owner"] = json!(c.executor);
            r["executor"] = json!(route.actuator);
            r["body"] = json!(route.body);
            r["target"] = json!(route.target);
            r["kind"] = step["kind"].clone();
            r["payload"] = step["payload"].clone();
            schema(&r)
        });
        if !supported {
            finish(ctx, &c, &j, false)?;
            continue;
        }
        let cmd = j.parent["payload"]["command"].as_str().unwrap();
        // Explicit physical stop cancels outstanding work on THIS body only;
        // speech barge-in is not subscribed and cannot cancel a build.
        if cmd == "stop" {
            let mut keep = Vec::new();
            for old in s.jobs.drain(..) {
                if old.parent["payload"]["body"] == j.parent["payload"]["body"] {
                    if let Some(child) = &old.child {
                        emit(
                            ctx,
                            &c,
                            "intent.cancel",
                            tuple(child),
                            &old.correlation,
                            child["deadline"].as_u64().unwrap(),
                        )?;
                    }
                    finish(ctx, &c, &old, false)?;
                } else {
                    keep.push(old);
                }
            }
            s.jobs = keep;
        }
        let work = ["build-shelter", "gather-wood", "scout-stash"].contains(&cmd);
        if (cmd != "stop" && s.jobs.len() >= 16)
            || (work
                && s.jobs
                    .iter()
                    .any(|a| a.parent["payload"]["body"] == j.parent["payload"]["body"]))
        {
            finish(ctx, &c, &j, false)?;
            continue;
        }
        if j.steps.is_empty() {
            finish(ctx, &c, &j, true)?;
        } else {
            dispatch(ctx, &c, &mut j)?;
            ctx.timer(
                j.parent["request"].as_str().unwrap(),
                j.parent["deadline"].as_u64().unwrap(),
            )?;
            s.jobs.push(j);
        }
    }
    ctx.write_file(
        STATE,
        &serde_json::to_vec(&s).map_err(|_| HostError::InvalidArgument)?,
    )
}
#[coglet]
fn guest_handle<H: Host>(ctx: &mut Context<'_, H>, events: &[Event]) -> Result<(), HostError> {
    wake(ctx, events)
}
