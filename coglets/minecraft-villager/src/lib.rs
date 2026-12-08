//! Independent ABI 1.0 village policy. The host authenticates observations and
//! grants; model output selects finite reviewed choices, never authority or prose.
use coglet_fast_loop::{Budget, Command, Controller, Exhausted, FastLoop};
use coglet_guest_rust::{Context, Event, Host, HostError, coglet};
use coglet_memory::index::{INDEX_VERSION, Index, IndexedRecord, Origin, Provenance};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{cell::RefCell, collections::BTreeMap};

pub const CONFIG: &str = "/code/villager.json";
pub const STATE: &str = "/data/villager-state.json";
pub const MEMORY: &str = "/data/memory-state.json";
pub const LOOP: &str = "/data/villager-loop.json";
pub const PIN: &str = include_str!("../../../connector/runtime/minecraft.catalog.v1.sha256");
pub const MAX_TURNS: u64 = 3;
pub const WINDOW_US: u64 = 60_000_000;
// Bounded local work budget: up to 5s native execution plus separate 5s
// router deliveries for look/work and their terminal reports. This is not a
// speech/model deadline extension: current click and observation fences still
// apply independently, and no host may rewrite an issued work deadline.
pub const ACTION_DEADLINE_US: u64 = 30_000_000;

// Kept byte-equal to the existing product dialogue. Tests check the JS source.
pub const LINES: [(&str, &str); 11] = [
    (
        "forge",
        "The forge is warm today. How is the village doing?",
    ),
    ("bread", "The bakery smells of fresh bread this morning."),
    ("books", "A quiet afternoon is a good time for a book."),
    ("herbs", "The garden herbs are growing well this season."),
    (
        "harvest",
        "There is always something to tend in the garden.",
    ),
    ("square", "It is good to meet everyone by the fountain."),
    ("agree", "That sounds like a pleasant day in the village."),
    (
        "help",
        "I noticed a helper nearby. The village is busy today.",
    ),
    (
        "build",
        "There is building work nearby. The village keeps changing.",
    ),
    (
        "welcome",
        "Welcome! We were just talking about village life.",
    ),
    (
        "goodbye",
        "Until next time. I should get back to my daily rounds.",
    ),
];
pub fn line(id: &str) -> Option<&'static str> {
    LINES.iter().find(|(k, _)| *k == id).map(|(_, s)| *s)
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub alias: String,
    pub persona: String,
    pub coglet: String,
    pub executor: String,
    pub body: String,
    pub target: String,
    pub surface: String,
    pub llm_sender: String,
    pub route: String,
    pub landmarks: Vec<Point>,
}
fn principal(s: &str, prefix: &str) -> bool {
    s.strip_prefix(prefix).is_some_and(|s| hex(s, 64))
}
fn body(s: &str, prefix: &str) -> bool {
    s.strip_prefix(prefix).is_some_and(|id| {
        !id.is_empty()
            && id.len() <= 126
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}
fn hex(s: &str, n: usize) -> bool {
    s.len() == n
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
impl Config {
    pub fn valid(&self) -> bool {
        matches!(
            self.alias.as_str(),
            "coglet:tavi" | "coglet:mira" | "coglet:ada" | "coglet:cora" | "coglet:oren"
        ) && !self.persona.is_empty()
            && self.persona.len() <= 512
            && principal(&self.coglet, "coglet:")
            && principal(&self.executor, "coglet:")
            && self.coglet != self.executor
            && principal(&self.surface, "surface:")
            && principal(&self.llm_sender, "hub:")
            && body(&self.body, "h_")
            && !self.target.is_empty()
            && self.target.len() <= 128
            && !self.route.is_empty()
            && self.route.len() <= 128
            && (2..=16).contains(&self.landmarks.len())
            && self.landmarks.iter().all(|p| {
                (-10000..=10000).contains(&p.x)
                    && (-10000..=10000).contains(&p.z)
                    && (-64..=319).contains(&p.y)
            })
    }
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Said {
    pub request: String,
    pub speaker: String,
    // Only already moderated, finite dialogue identifiers enter persistent memory.
    pub line: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Click {
    pub player: String,
    pub click: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Voice {
    pub player: String,
    pub text: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Observation {
    #[serde(default)]
    pub voice: Option<Voice>,
    pub sequence: u64,
    pub active: bool,
    pub nearby: Option<String>,
    pub said: Option<Said>,
    pub click: Option<Click>,
}
impl Observation {
    fn valid(&self) -> bool {
        self.voice.as_ref().is_none_or(|v| {
            // Match the JavaScript ingress's UTF-16 code-unit bound, not UTF-8 bytes.
            body(&v.player, "p_")
                && !v.text.trim().is_empty()
                && v.text.encode_utf16().count() <= 512
        }) && self.nearby.as_ref().is_none_or(|s| body(s, "h_"))
            && self.said.as_ref().is_none_or(|s| {
                hex(&s.request, 32) && body(&s.speaker, "h_") && line(&s.line).is_some()
            })
            && self.click.as_ref().is_none_or(|c| {
                body(&c.player, "p_") && !c.click.is_empty() && c.click.len() <= 128
            })
    }
}
#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct State {
    config: Option<Config>,
    sequence: Option<u64>,
    window: u64,
    spoken: u64,
    next_speech: u64,
    reply_until: u64,
    heard: Vec<String>,
    stopped: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub landmark: usize,
    pub line: Option<String>,
    #[serde(default)]
    used: bool,
}
#[derive(Clone, Serialize, Deserialize)]
struct Tick {
    observation: Observation,
    request: String,
    deadline: u64,
    can_speak: bool,
    memory: Vec<String>,
}
#[derive(Default)]
struct Decisions {
    spoke: bool,
}
struct Villager {
    config: Config,
    decisions: RefCell<Decisions>,
}
impl Villager {
    fn command(&self, t: &Tick, kind: &str, payload: Value) -> Command {
        Command {
            capability: "intent.request".into(),
            args: json!({
                "request": t.request, "owner":self.config.coglet, "executor":self.config.executor,
                "turn":t.request, "call":t.request, "epoch":1, "deadline":t.deadline,
                "catalog":PIN.trim(), "kind":kind, "body":self.config.body,
                "target":self.config.target, "payload":payload,
            })
            .as_object()
            .unwrap()
            .clone(),
        }
    }
}
impl Controller for Villager {
    type Plan = Plan;
    type Obs = Tick;
    fn observation_kind(&self) -> &str {
        "village.tick"
    }
    fn parse_observation(&self, v: &Value) -> Option<Tick> {
        serde_json::from_value(v.clone()).ok()
    }
    fn is_terminal(&self, t: &Tick) -> bool {
        !t.observation.active
    }
    fn decide(
        &self,
        t: &Tick,
        p: Option<&mut Plan>,
        budget: &mut Budget,
    ) -> Result<Option<Command>, Exhausted> {
        budget.charge(1)?;
        let Some(p) = p else { return Ok(None) };
        if p.used {
            return Ok(None);
        }
        // Spend the plan once. Staging is NOT an effect receipt and never retried.
        p.used = true;
        if t.can_speak {
            if let Some(text) = p.line.as_deref().and_then(line) {
                self.decisions.borrow_mut().spoke = true;
                if let Some(c) = &t.observation.click {
                    return Ok(Some(self.command(t, "minecraft.villager.say", json!({
                        "villager":self.config.body,"player":c.player,"click":c.click,"text":text
                    }))));
                }
                return Ok(Some(self.command(
                    t,
                    "minecraft.villager.say_local",
                    json!({"text":text}),
                )));
            }
        }
        Ok(Some(self.command(
            t,
            "minecraft.villager.move",
            serde_json::to_value(&self.config.landmarks[p.landmark]).unwrap(),
        )))
    }
    fn fallback(&self, _: &Tick) -> Option<Command> {
        None
    }
    fn wants_plan(&self, _: &Tick, p: Option<&Plan>) -> bool {
        p.is_none()
    }
    fn plan_request(&self, t: &Tick) -> Map<String, Value> {
        json!({"persona":self.config.persona, "landmarks":self.config.landmarks,
            "heard":t.memory,"nearby":t.observation.nearby,"addressed":t.observation.click.is_some() || t.observation.voice.is_some(),
            "voice":t.observation.voice.as_ref().map(|v| &v.text),
            "can_speak":t.can_speak,"choices":LINES.iter().map(|(k,_)| *k).collect::<Vec<_>>(),
            "instruction":"Return only {landmark: index, line: choice or null}. Choose village conversation or a stroll. Never author prose or identify a player."
        }).as_object().unwrap().clone()
    }
    fn parse_plan(&self, v: &Value) -> Option<Plan> {
        // The model never sets internal progress, scopes, bodies or wire parameters.
        let m = v.as_object()?;
        if m.len() != 2 || !m.contains_key("landmark") || !m.contains_key("line") {
            return None;
        }
        let landmark = usize::try_from(m["landmark"].as_u64()?).ok()?;
        let speech = if m["line"].is_null() {
            None
        } else {
            Some(m["line"].as_str()?.to_owned())
        };
        (landmark < self.config.landmarks.len()
            && speech.as_ref().is_none_or(|s| line(s).is_some()))
        .then_some(Plan {
            landmark,
            line: speech,
            used: false,
        })
    }
    fn plan_finished(&self, _: &Tick, p: &Plan) -> bool {
        p.used
    }
}
fn engine(c: &Config) -> FastLoop<Villager> {
    FastLoop::new(
        Villager {
            config: c.clone(),
            decisions: RefCell::new(Decisions::default()),
        },
        coglet_fast_loop::Config {
            coglet: c.coglet.clone(),
            llm_sender: c.llm_sender.clone(),
            route: c.route.clone(),
            tick_budget: 4,
            plan_ttl_ticks: 2,
            plan_timeout_ticks: 3,
            backoff_ticks: 2,
            action_deadline_us: ACTION_DEADLINE_US,
            state_path: LOOP.into(),
        },
    )
}
fn read_json<T: for<'a> Deserialize<'a>, H: Host>(
    ctx: &mut Context<'_, H>,
    path: &str,
    cap: usize,
) -> Result<Option<T>, HostError> {
    let Some(raw) = ctx.read_file(path)? else {
        return Ok(None);
    };
    if raw.len() > cap {
        return Err(HostError::ResourceExhausted);
    }
    serde_json::from_slice(&raw)
        .map(Some)
        .map_err(|_| HostError::InvalidArgument)
}
fn write_json<T: Serialize, H: Host>(
    ctx: &mut Context<'_, H>,
    path: &str,
    v: &T,
) -> Result<(), HostError> {
    ctx.write_file(
        path,
        &serde_json::to_vec(v).map_err(|_| HostError::InvalidArgument)?,
    )
}
fn memory<H: Host>(
    ctx: &mut Context<'_, H>,
    c: &Config,
) -> Result<(Index, Vec<String>), HostError> {
    let Some(bytes) = ctx.read_file(MEMORY)? else {
        return Ok((
            Index::build(INDEX_VERSION, vec![]).map_err(|_| HostError::InvalidArgument)?,
            vec![],
        ));
    };
    if bytes.len() > 32768 {
        return Err(HostError::ResourceExhausted);
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Snapshot {
        version: u32,
        records: Vec<IndexedRecord>,
    }
    let snapshot: Snapshot =
        serde_json::from_slice(&bytes).map_err(|_| HostError::InvalidArgument)?;
    if snapshot.version != INDEX_VERSION || snapshot.records.len() > 64 {
        return Err(HostError::InvalidArgument);
    }
    for r in &snapshot.records {
        let Some((speaker, choice)) = r.text.split_once(' ') else {
            return Err(HostError::InvalidArgument);
        };
        if r.provenance.owner_principal != c.coglet
            || r.provenance.scope != format!("village:{}", c.body)
            || r.provenance.source_id != c.surface
            || !matches!(r.provenance.origin, Origin::Local)
            || !body(speaker, "h_")
            || line(choice).is_none()
        {
            return Err(HostError::PermissionDenied);
        }
    }
    let index = Index::decode(&bytes).map_err(|_| HostError::InvalidArgument)?;
    let context = snapshot
        .records
        .iter()
        .rev()
        .take(8)
        .map(|r| r.text.clone())
        .collect();
    Ok((index, context))
}
fn remember<H: Host>(
    ctx: &mut Context<'_, H>,
    c: &Config,
    said: &Said,
    slot: usize,
) -> Result<(), HostError> {
    let (mut index, _) = memory(ctx, c)?;
    // Bounded lifetime memory (64 facts), no eviction of the replay fence.
    index
        .write_local(
            IndexedRecord {
                id: format!("heard:{slot:02}"),
                text: format!("{} {}", said.speaker, said.line),
                revision: 1,
                provenance: Provenance {
                    origin: Origin::Local,
                    source_id: c.surface.clone(),
                    source_generation: 1,
                    owner_principal: c.coglet.clone(),
                    scope: format!("village:{}", c.body),
                },
            },
            None,
        )
        .map_err(|_| HostError::ResourceExhausted)?;
    ctx.write_file(
        MEMORY,
        &index.encode().map_err(|_| HostError::ResourceExhausted)?,
    )
}
/// Host MUST enforce event source authenticity, nearby/click validity and
/// transactionality. Missing/changed configuration and shutdown fence late replies.
pub fn wake<H: Host>(ctx: &mut Context<'_, H>, events: &[Event]) -> Result<(), HostError> {
    let Some(c) = read_json::<Config, _>(ctx, CONFIG, 8192)? else {
        if let Some(mut s) = read_json::<State, _>(ctx, STATE, 32768)? {
            if let Some(old) = &s.config {
                let fl = engine(old);
                let mut state = fl.load(ctx)?;
                state.pending = None;
                state.plan = None;
                state.done = true;
                ctx.write_file(LOOP, &state.to_bytes()?)?;
            }
            s.stopped = true;
            write_json(ctx, STATE, &s)?;
        }
        return Ok(());
    };
    if !c.valid() {
        return Err(HostError::InvalidArgument);
    }
    let mut s: State = read_json(ctx, STATE, 32768)?.unwrap_or_default();
    if s.config.as_ref().is_some_and(|old| *old != c) {
        return Err(HostError::PermissionDenied);
    }
    s.config = Some(c.clone());
    let fl = engine(&c);
    if s.stopped {
        return Ok(());
    }
    // A shutdown is terminal for this installation. Host must also cancel native
    // outstanding work and revoke its actuator before reaping the process.
    if events
        .iter()
        .any(|e| e.source == c.surface && e.kind == "village.shutdown")
    {
        let mut state = fl.load(ctx)?;
        state.pending = None;
        state.plan = None;
        state.done = true;
        ctx.write_file(LOOP, &state.to_bytes()?)?;
        s.stopped = true;
        return write_json(ctx, STATE, &s);
    }
    fl.wake(
        ctx,
        &events
            .iter()
            .filter(|e| e.kind == "runtime.inbox")
            .cloned()
            .collect::<Vec<_>>(),
    )?;
    for e in events
        .iter()
        .filter(|e| e.source == c.surface && e.kind == "village.observe")
    {
        let value = coglet_types::Value::Map(
            e.payload
                .iter()
                .map(|(k, v)| (coglet_types::Value::Text(k.clone()), v.clone()))
                .collect(),
        );
        let Ok(obs) = value.deserialized::<Observation>() else {
            continue;
        };
        if !obs.valid() || s.sequence.is_some_and(|n| obs.sequence <= n) {
            continue;
        }
        s.sequence = Some(obs.sequence);
        if !obs.active {
            let mut state = fl.load(ctx)?;
            state.plan = None;
            state.pending = None;
            state.done = true;
            ctx.write_file(LOOP, &state.to_bytes()?)?;
            s.stopped = true;
            break;
        }
        if ctx.logical_time.saturating_sub(s.window) >= WINDOW_US {
            s.window = ctx.logical_time;
            s.spoken = 0;
        }
        let fresh_heard = if let Some(said) = &obs.said {
            let key = format!("{}:{}", said.speaker, said.request);
            if said.speaker != c.body && !s.heard.contains(&key) && s.heard.len() < 64 {
                remember(ctx, &c, said, s.heard.len())?;
                s.heard.push(key);
                true
            } else {
                false
            }
        } else {
            false
        };
        if fresh_heard {
            s.reply_until = ctx.logical_time.saturating_add(15_000_000);
        }
        // An explicit new addressed voice turn supersedes only this villager's
        // conversational plan, never owner-helper WorkRouter jobs. Raw voice is
        // used in this request only and is not written into the memory Index.
        if obs.voice.is_some() {
            let mut state = fl.load(ctx)?;
            state.pending = None;
            state.plan = None;
            ctx.write_file(LOOP, &state.to_bytes()?)?;
            s.reply_until = ctx.logical_time.saturating_add(15_000_000);
        }
        let can_speak = ctx.logical_time >= s.next_speech
            && s.spoken < MAX_TURNS
            && (ctx.logical_time < s.reply_until
                || obs.click.is_some()
                || obs.voice.is_some()
                || s.spoken == 0);
        let id = ctx.next_id()?;
        // Facing is a separate scoped intent; it cannot steal a model's request ID.
        let facing = obs
            .click
            .as_ref()
            .map(|c| &c.player)
            .or(obs.voice.as_ref().map(|v| &v.player))
            .or(obs.nearby.as_ref());
        if let Some(target) = facing {
            let tick = Tick {
                observation: obs.clone(),
                request: id,
                deadline: ctx.logical_time.saturating_add(ACTION_DEADLINE_US),
                can_speak: false,
                memory: vec![],
            };
            let command =
                fl.controller
                    .command(&tick, "minecraft.villager.look", json!({"target":target}));
            let args = command
                .args
                .iter()
                .map(|(k, v)| {
                    Ok((
                        k.clone(),
                        coglet_types::Value::serialized(v)
                            .map_err(|_| HostError::InvalidArgument)?,
                    ))
                })
                .collect::<Result<BTreeMap<_, _>, HostError>>()?;
            let action_id = ctx.next_id()?;
            ctx.emit(&coglet_guest_rust::Action {
                id: action_id,
                coglet: c.coglet.clone(),
                capability: command.capability,
                args,
                deadline: tick.deadline,
                correlation_id: e.correlation_id.clone(),
            })?;
        }
        let request = ctx.next_id()?;
        let tick = Tick {
            observation: obs,
            request,
            deadline: ctx.logical_time.saturating_add(ACTION_DEADLINE_US),
            can_speak,
            memory: memory(ctx, &c)?.1,
        };
        let mut event = e.clone();
        event.kind = "village.tick".into();
        event.payload = coglet_types::Value::serialized(&tick)
            .map_err(|_| HostError::InvalidArgument)?
            .deserialized()
            .map_err(|_| HostError::InvalidArgument)?;
        fl.wake(ctx, &[event])?;
        if fl.controller.decisions.borrow().spoke {
            s.spoken += 1;
            s.reply_until = 0;
            s.next_speech = ctx.logical_time.saturating_add(5_000_000);
            fl.controller.decisions.borrow_mut().spoke = false;
        }
    }
    write_json(ctx, STATE, &s)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)]
    struct Files(BTreeMap<String, Vec<u8>>);
    impl Host for Files {
        fn call(&mut self, _: coglet_guest_rust::Operation, _: &[u8]) -> i32 {
            panic!("memory test stages no effects")
        }
        fn read_file(&mut self, p: &str) -> Result<Option<Vec<u8>>, HostError> {
            Ok(self.0.get(p).cloned())
        }
        fn write_file(&mut self, p: &str, bytes: &[u8]) -> Result<(), HostError> {
            self.0.insert(p.into(), bytes.to_vec());
            Ok(())
        }
    }
    #[test]
    fn voice_limit_matches_javascript_utf16_units() {
        for (text, valid) in [
            (format!("Tavi, {}", "界".repeat(200)), true),
            ("界".repeat(512), true),
            ("界".repeat(513), false),
            ("😀".repeat(256), true),
            ("😀".repeat(257), false),
        ] {
            let observation = Observation {
                voice: Some(Voice {
                    player: "p_owner".into(),
                    text,
                }),
                sequence: 1,
                active: true,
                nearby: None,
                said: None,
                click: None,
            };
            assert_eq!(observation.valid(), valid);
        }
    }
    #[test]
    fn model_context_contains_newest_eight_facts_after_tenth_slot() {
        let c: Config = serde_json::from_value(json!({
            "alias":"coglet:tavi","persona":"Warm weaponsmith","coglet":format!("coglet:{}", "1".repeat(64)),
            "executor":format!("coglet:{}","2".repeat(64)),"body":"h_tavi","target":"village",
            "surface":format!("surface:{}","3".repeat(64)),"llm_sender":format!("hub:{}","4".repeat(64)),
            "route":"recorded","landmarks":[{"x":0,"y":78,"z":6},{"x":10,"y":78,"z":0}]
        })).unwrap();
        let mut files = Files::default();
        let mut ctx = Context::new(&mut files, 0, 1, 17);
        for slot in 0..30 {
            remember(
                &mut ctx,
                &c,
                &Said {
                    request: format!("{slot:032x}"),
                    speaker: format!("h_neighbor_{slot}"),
                    line: "agree".into(),
                },
                slot,
            )
            .unwrap();
        }
        let (_, recent) = memory(&mut ctx, &c).unwrap();
        let expected = (22..30)
            .rev()
            .map(|n| format!("h_neighbor_{n} agree"))
            .collect::<Vec<_>>();
        let t = Tick {
            observation: Observation {
                voice: None,
                sequence: 1,
                active: true,
                nearby: None,
                said: None,
                click: None,
            },
            request: "a".repeat(32),
            deadline: 10_000_000,
            can_speak: false,
            memory: recent,
        };
        assert_eq!(
            engine(&c).controller.plan_request(&t)["heard"],
            json!(expected)
        );
    }
}

#[coglet]
fn guest<H: Host>(ctx: &mut Context<'_, H>, events: &[Event]) -> Result<(), HostError> {
    wake(ctx, events)
}
