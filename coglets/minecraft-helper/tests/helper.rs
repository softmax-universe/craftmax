use coglet_guest_rust::{Context, Event, Host, HostError, Operation};
use minecraft_helper::{Body, CONFIG, Config, MEMORY, PIN, STATE, wake};
use serde_json::{Value, json};
use std::collections::BTreeMap;
const OWNER: &str = "coglet:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EXEC: &str = "coglet:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ROUTER: &str = "surface:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const ACT: &str = "coglet:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const ACT2: &str = "coglet:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const CORR: &str = "0123456789abcdef0123456789abcdef";
#[derive(Default, Clone)]
struct Sim {
    files: BTreeMap<String, Vec<u8>>,
    actions: Vec<Value>,
    timers: Vec<Value>,
    deny: bool,
}
impl Host for Sim {
    fn call(&mut self, op: Operation, bytes: &[u8]) -> i32 {
        let rule = match op {
            Operation::Emit => "common::action",
            Operation::Timer => "abi::timer-request",
            _ => panic!("No inference or blocking calls permitted"),
        };
        let v = coglet_types::decode_typed(rule, bytes).unwrap();
        if self.deny {
            return 2;
        }
        match op {
            Operation::Emit => self.actions.push(v),
            Operation::Timer => self.timers.push(v),
            _ => unreachable!(),
        };
        0
    }
    fn read_file(&mut self, p: &str) -> Result<Option<Vec<u8>>, HostError> {
        Ok(self.files.get(p).cloned())
    }
    fn write_file(&mut self, p: &str, b: &[u8]) -> Result<(), HostError> {
        self.files.insert(p.into(), b.into());
        Ok(())
    }
}
fn config() -> Config {
    Config {
        command_body: "h_helper".into(),
        command_target: "owner-seat".into(),
        owner: OWNER.into(),
        executor: EXEC.into(),
        router: ROUTER.into(),
        player: "p_owner".into(),
        bodies: vec![
            Body {
                body: "h_allay".into(),
                target: "paper".into(),
                actuator: ACT.into(),
                class: "allay".into(),
            },
            Body {
                body: "h_golem".into(),
                target: "paper".into(),
                actuator: ACT2.into(),
                class: "golem".into(),
            },
        ],
    }
}
fn sim() -> Sim {
    let mut s = Sim::default();
    s.files
        .insert(CONFIG.into(), serde_json::to_vec(&config()).unwrap());
    s
}
fn event(kind: &str, payload: Value) -> Event {
    serde_json::from_value(json!({"kind":kind,"source":ROUTER,"seq":1,"logical_time":1,"correlation_id":CORR,"payload":payload})).unwrap()
}
fn assign(n: u64, cmd: &str, body: &str) -> Event {
    let mut payload = json!({"command":cmd,"body":body});
    if ["come here", "build-shelter", "gather-wood", "scout-stash"].contains(&cmd) {
        payload["at"] = json!({"x":0,"y":64,"z":0});
    }
    if cmd == "build-shelter" {
        payload["block"] = json!("minecraft:oak_planks");
    }
    event(
        "intent.assign",
        json!({"request":format!("{n:032x}"),"owner":OWNER,"executor":EXEC,"turn":"11111111111111111111111111111111","call":format!("{n:032x}"),"epoch":1,"deadline":100000000,"catalog":PIN.trim(),"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","payload":payload}),
    )
}
fn run(s: &mut Sim, n: u64, events: &[Event]) -> Result<(), HostError> {
    wake(&mut Context::new(s, n, n, 42), events)
}
fn report(child: &Value, success: bool) -> Event {
    let mut p = Value::Object(
        [
            "request", "owner", "executor", "turn", "call", "epoch", "deadline",
        ]
        .into_iter()
        .map(|k| (k.into(), child[k].clone()))
        .collect(),
    );
    p["status"] = json!(if success { "succeeded" } else { "failed" });
    p["summary"] = json!("Synthetic adapter receipt");
    if !success {
        p["error"] = json!({"code":"unavailable","message":"refused","retryable":false});
    }
    event("intent.report", p)
}
fn last_child(s: &Sim) -> Value {
    s.actions
        .iter()
        .rev()
        .find(|a| a["capability"] == "intent.request")
        .unwrap()["args"]
        .clone()
}
#[test]
fn immediate_all_fast_ops_without_slow_reply_or_voice_blocking() {
    let mut s = sim();
    run(&mut s, 1, &[assign(1, "build-shelter", "h_golem")]).unwrap();
    for (i, cmd) in ["follow", "come here", "status", "menu", "stop"]
        .iter()
        .enumerate()
    {
        let before = s.actions.len();
        run(
            &mut s,
            i as u64 + 2,
            &[assign(i as u64 + 2, cmd, "h_allay")],
        )
        .unwrap();
        assert!(s.actions.len() > before, "{cmd} must dispatch in this wake");
    }
    assert!(
        s.actions
            .iter()
            .any(|a| a["args"]["payload"]["op"] == "mc.follow")
    );
    assert!(
        s.actions
            .iter()
            .any(|a| a["capability"] == "intent.complete")
    );
    assert_eq!(
        serde_json::from_slice::<Value>(&s.files[STATE]).unwrap()["jobs"][0]["parent"]["payload"]["body"],
        "h_golem"
    );
}
#[test]
fn every_skill_completes_only_after_each_exact_child_report() {
    for cmd in ["build-shelter", "gather-wood", "scout-stash"] {
        let mut s = sim();
        run(&mut s, 1, &[assign(1, cmd, "h_golem")]).unwrap();
        let mut count = 0;
        while !s
            .actions
            .iter()
            .any(|a| a["capability"] == "intent.complete")
        {
            let child = last_child(&s);
            assert_eq!(child["body"], "h_golem");
            assert_eq!(child["executor"], ACT2);
            assert_eq!(child["owner"], EXEC);
            count += 1;
            assert!(count <= 32);
            run(&mut s, count + 1, &[report(&child, true)]).unwrap();
        }
        let r = s.actions.last().unwrap().clone();
        assert_eq!(r["args"]["status"], "succeeded");
        assert_eq!(r["args"]["owner"], OWNER);
        let summary: Value = serde_json::from_str(r["args"]["summary"].as_str().unwrap()).unwrap();
        assert_eq!(summary["confirmed_steps"], count);
        assert!(count >= 3);
        assert!(s.files.contains_key(MEMORY));
        run(&mut s, 50, &[assign(1, cmd, "h_golem")]).unwrap();
        assert_eq!(s.actions.last().unwrap(), &r);
    }
}
#[test]
fn foreign_owner_source_body_pin_and_payload_fail_closed() {
    for case in 0..7 {
        let mut s = sim();
        let mut v = serde_json::to_value(assign(1, "follow", "h_allay")).unwrap();
        match case {
            0 => v["source"] = json!(ACT),
            1 => v["payload"]["owner"] = json!(ACT),
            2 => v["payload"]["executor"] = json!(ACT),
            3 => v["payload"]["body"] = json!("h_stranger"),
            4 => v["payload"]["catalog"] = json!("0".repeat(64)),
            5 => v["payload"]["payload"]["player"] = json!("p_victim"),
            _ => v["payload"]["deadline"] = json!(1),
        };
        run(&mut s, 1, &[serde_json::from_value(v).unwrap()]).unwrap();
        assert!(s.actions.is_empty(), "case {case}");
    }
}
#[test]
fn wrong_tuple_duplicate_and_failed_reports_never_advance_work() {
    let mut s = sim();
    run(&mut s, 1, &[assign(1, "gather-wood", "h_allay")]).unwrap();
    let child = last_child(&s);
    let count = s.actions.len();
    let mut wrong = report(&child, true);
    wrong.correlation_id = "f".repeat(32);
    run(&mut s, 2, &[wrong]).unwrap();
    assert_eq!(s.actions.len(), count);
    let mut wrong = serde_json::to_value(report(&child, true)).unwrap();
    wrong["payload"]["epoch"] = json!(2);
    run(&mut s, 3, &[serde_json::from_value(wrong).unwrap()]).unwrap();
    assert_eq!(s.actions.len(), count);
    run(&mut s, 4, &[report(&child, true)]).unwrap();
    let count = s.actions.len();
    run(&mut s, 5, &[report(&child, true)]).unwrap();
    assert_eq!(s.actions.len(), count);
    let next = last_child(&s);
    run(&mut s, 6, &[report(&next, false)]).unwrap();
    assert_eq!(s.actions.last().unwrap()["args"]["status"], "failed");
    assert!(!s.files.contains_key(MEMORY));
}
#[test]
fn stop_cancels_only_selected_body_and_barge_in_does_not_cancel() {
    let mut s = sim();
    run(
        &mut s,
        1,
        &[
            assign(1, "build-shelter", "h_golem"),
            assign(2, "gather-wood", "h_allay"),
        ],
    )
    .unwrap();
    run(&mut s, 2, &[event("voice.barge_in", json!({}))]).unwrap();
    let before = s.actions.len();
    run(&mut s, 3, &[assign(3, "stop", "h_golem")]).unwrap();
    assert_eq!(s.actions[before]["capability"], "intent.cancel");
    assert_eq!(s.actions[before]["args"]["executor"], ACT2);
    let state: Value = serde_json::from_slice(&s.files[STATE]).unwrap();
    assert_eq!(state["jobs"].as_array().unwrap().len(), 2);
}
#[test]
fn owner_memory_volume_and_config_cannot_be_rebound() {
    let mut a = sim();
    run(&mut a, 1, &[assign(1, "status", "h_allay")]).unwrap();
    let child = last_child(&a);
    run(&mut a, 2, &[report(&child, true)]).unwrap();
    let mut b = sim();
    let mut cfg = config();
    cfg.owner = ACT.into();
    b.files
        .insert(CONFIG.into(), serde_json::to_vec(&cfg).unwrap());
    b.files.insert(MEMORY.into(), a.files[MEMORY].clone());
    assert_eq!(run(&mut b, 3, &[]), Err(HostError::PermissionDenied));
    assert!(b.actions.is_empty());
    a.files
        .insert(CONFIG.into(), serde_json::to_vec(&cfg).unwrap());
    assert_eq!(run(&mut a, 3, &[]), Err(HostError::PermissionDenied));
    let mut a = sim();
    run(&mut a, 1, &[assign(1, "follow", "h_allay")]).unwrap();
    let cfg = a.files.remove(CONFIG).unwrap();
    run(&mut a, 2, &[]).unwrap();
    a.files.insert(CONFIG.into(), cfg);
    assert_eq!(run(&mut a, 3, &[]), Err(HostError::PermissionDenied));
}
#[test]
fn golem_shelter_uses_collision_free_external_stances_in_reach() {
    let mut s = sim();
    run(&mut s, 1, &[assign(1, "build-shelter", "h_golem")]).unwrap();
    let mut stance = (0.0_f64, 64.0_f64, 0.0_f64);
    let mut placed = 0;
    for step in 2..40 {
        let child = last_child(&s);
        let op = child["payload"]["op"].as_str().unwrap();
        let a = &child["payload"]["args"];
        let p = (
            a["x"].as_i64().unwrap() as f64 + 0.5,
            a["y"].as_i64().unwrap() as f64,
            a["z"].as_i64().unwrap() as f64 + 0.5,
        );
        let safe = if op == "mc.goto" {
            stance = p;
            true
        } else {
            placed += 1;
            let overlap = (stance.0 - 0.7 < p.0 + 0.5 && stance.0 + 0.7 > p.0 - 0.5)
                && (stance.2 - 0.7 < p.2 + 0.5 && stance.2 + 0.7 > p.2 - 0.5)
                && stance.1 < p.1 + 1.0
                && stance.1 + 2.7 > p.1;
            let d2 = (stance.0 - p.0).powi(2)
                + (stance.1 + 2.3 - (p.1 + 0.5)).powi(2)
                + (stance.2 - p.2).powi(2);
            let feet_d2 = (stance.0 - p.0).powi(2)
                + (stance.1 - (p.1 + 0.5)).powi(2)
                + (stance.2 - p.2).powi(2);
            !overlap && d2 <= 16.0 && feet_d2 <= 16.0
        };
        // A collision-aware offline actuator refuses unsafe steps, rather than
        // blindly approving a geometrically impossible Golem build.
        run(&mut s, step, &[report(&child, safe)]).unwrap();
        if s.actions.last().unwrap()["capability"] == "intent.complete" {
            assert_eq!(s.actions.last().unwrap()["args"]["status"], "succeeded");
            assert_eq!(placed, 23);
            return;
        }
    }
    panic!("shelter did not finish");
}

#[test]
fn guest_child_executes_through_real_slice1_surface_and_loopback_connector() {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let mut s = sim();
    let mut cfg = config();
    cfg.bodies[0].body = "h_tavi".into();
    cfg.bodies[0].target = "village-one".into();
    s.files
        .insert(CONFIG.into(), serde_json::to_vec(&cfg).unwrap());
    run(&mut s, 1, &[assign(1, "come here", "h_tavi")]).unwrap();
    let child_request = last_child(&s);
    let mut child = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../connector/test/minecraft-native-actuator.mjs"
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(child_request.to_string().as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let proof: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(proof["applications"], 1);
    assert_eq!(proof["body"], "h_tavi");
    run(
        &mut s,
        2,
        &[event("intent.report", proof["report"].clone())],
    )
    .unwrap();
    assert_eq!(s.actions.last().unwrap()["capability"], "intent.complete");
    assert_eq!(s.actions.last().unwrap()["args"]["status"], "succeeded");
    assert!(
        s.actions.last().unwrap()["args"]["summary"]
            .as_str()
            .unwrap()
            .contains("arrived")
    );
}

#[test]
#[ignore = "requires the built WASI artifact; check.sh runs this explicitly"]
fn wasm_abi_replay_matches_native_effects_and_memory() {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut s = sim();
    let mut batches = Vec::new();
    let mut boundary = serde_json::to_value(assign(900, "build-shelter", "h_golem")).unwrap();
    boundary["payload"]["payload"]["at"]["x"] = json!(10000);
    let initial = vec![
        serde_json::from_value(boundary).unwrap(),
        assign(901, "stop", "h_allay"),
        assign(1, "build-shelter", "h_golem"),
        assign(2, "follow", "h_allay"),
    ];
    batches.push(
        coglet_types::encode_profile(&coglet_types::Value::serialized(&initial).unwrap()).unwrap(),
    );
    run(&mut s, 1, &initial).unwrap();
    let mut step = 2;
    // Complete follow and shelter in their actual emitted order, retaining each
    // authenticated report as replay input, not synthesizing a successful guest.
    let mut cursor = 0;
    while cursor < s.actions.len() {
        let action = s.actions[cursor].clone();
        cursor += 1;
        if action["capability"] != "intent.request" {
            continue;
        }
        let events = vec![report(&action["args"], true)];
        batches.push(
            coglet_types::encode_profile(&coglet_types::Value::serialized(&events).unwrap())
                .unwrap(),
        );
        run(&mut s, step, &events).unwrap();
        step += 1;
    }
    let wasm = std::env::var("HELPER_WASM").expect("check.sh must provide the built WASI artifact");
    let mut child = Command::new("node")
        .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/wasm-host.mjs"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(
            serde_json::to_string(&json!({"wasm":wasm,"config":config(),"batches":batches}))
                .unwrap()
                .as_bytes(),
        )
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let proof: Value = serde_json::from_slice(&output.stdout).unwrap();
    let actual: Vec<Value> = proof["actions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| {
            let bytes: Vec<u8> = serde_json::from_value(a.clone()).unwrap();
            coglet_types::decode_typed("common::action", &bytes).unwrap()
        })
        .collect();
    assert_eq!(actual, s.actions);
    assert_eq!(
        proof["state"],
        String::from_utf8(s.files[STATE].clone()).unwrap()
    );
    assert_eq!(
        proof["memory"],
        String::from_utf8(s.files[MEMORY].clone()).unwrap()
    );
}

#[test]
fn deterministic_replay_and_expiry_without_inference() {
    let events = [
        assign(1, "follow", "h_allay"),
        assign(2, "scout-stash", "h_golem"),
    ];
    let mut a = sim();
    let mut b = sim();
    run(&mut a, 1, &events).unwrap();
    run(&mut b, 1, &events).unwrap();
    assert_eq!(a.actions, b.actions);
    assert_eq!(a.files, b.files);
    let child = last_child(&a);
    wake(
        &mut Context::new(&mut a, 2, 100000000, 42),
        &[report(&child, true)],
    )
    .unwrap();
    assert_eq!(a.actions.len(), 2);
}
