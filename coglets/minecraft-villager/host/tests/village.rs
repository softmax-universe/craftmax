#[path = "support/custody.rs"]
mod custody;
use craftmax_minecraft_villager::{LINES, LOOP, MEMORY, STATE};
use craftmax_village_host::Guest;
use serde_json::{Value, json};

fn config(n: usize) -> Value {
    let names = ["tavi", "mira", "ada", "cora", "oren"];
    let mut c: Value = serde_json::from_str(
        &std::fs::read_to_string(format!("../personas/{}.json", names[n])).unwrap(),
    )
    .unwrap();
    c["coglet"] = json!(format!("coglet:{:064x}", n + 1));
    c["executor"] = json!(format!("coglet:{:064x}", n + 101));
    c["body"] = json!(format!("h_{}", names[n]));
    c["target"] = json!("demo-paper");
    c["surface"] = json!(format!("surface:{:064x}", 1000));
    c["llm_sender"] = json!(format!("hub:{:064x}", 2000));
    c["route"] = json!("recorded-village");
    c
}
fn observe(c: &Value, n: u64, time: u64, said: Option<Value>) -> Value {
    json!({"source":c["surface"],"seq":n,"logical_time":time,"kind":"village.observe","correlation_id":format!("{n:032x}"),
        "payload":{"sequence":n,"active":true,"nearby":said.as_ref().map(|s|s["speaker"].clone()),"said":said,"click":null}})
}
fn reply(c: &Value, request: &Value, n: u64, time: u64, plan: Value) -> Value {
    json!({"source":c["llm_sender"],"seq":n,"logical_time":time,"kind":"llm.reply","correlation_id":request["correlation_id"],
        "payload":{"request_id":request["id"],"status":"succeeded","output":plan}})
}
fn fixtures() -> (Vec<u8>, Value) {
    (
        std::fs::read(
            std::env::var("CRAFTMAX_VILLAGER_WASM")
                .expect("run check.py: actual qualified Wasm required"),
        )
        .unwrap(),
        serde_json::from_slice(
            &std::fs::read(std::env::var("CRAFTMAX_VILLAGER_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap(),
    )
}
fn calls(record: &Value, op: &str) -> Vec<Value> {
    record["calls"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["op"] == op && c["result"] == 0)
        .map(|c| c["argument"].clone())
        .collect()
}
#[tokio::test]
async fn five_real_wasm_instances_hear_move_banter_remember_and_stop() {
    let (wasm, fixture) = fixtures();
    let mut configs = (0..5).map(config).collect::<Vec<_>>();
    let mut links = vec![];
    for c in &mut configs {
        links.push(custody::VillageLink::new(c).await);
    }
    let mut guests = configs
        .iter()
        .map(|c| Guest::new(c, &wasm, &fixture))
        .collect::<Vec<_>>();
    let mut pending = vec![None; 5];
    let mut heard = vec![None; 5];
    let mut speeches = [0; 5];
    let mut moves = [0; 5];
    let mut looks = [0; 5];
    let mut destinations: Vec<Vec<Value>> = vec![vec![]; 5];
    // Recorded plans arrive on the next committed step through the native inbox.
    // Surface fixtures route only confirmed finite speech to nearby siblings.
    // The harness never chooses a physical action: those bytes come from Wasm.
    for n in 0..30u64 {
        if n % 5 == 0 {
            println!("five-guest native tick {n}");
        }
        let time = 1_000_000 + n * 1_000_000;
        let mut next_heard = vec![None; 5];
        for i in 0..5 {
            let answer = pending[i].take().map(|p| {
                reply(
                    &configs[i],
                    &p,
                    n,
                    time,
                    json!({"landmark":(n as usize+i)%5,"line":if n<3{LINES[i].0}else{"agree"}}),
                )
            });
            let record = guests[i].step(
                time,
                vec![observe(&configs[i], n, time, heard[i].take())],
                answer,
            );
            for request in calls(&record, "llm") {
                assert!(pending[i].is_none());
                pending[i] = Some(request);
            }
            for action in calls(&record, "emit") {
                assert_eq!(action["capability"], "intent.request");
                assert_eq!(action["coglet"], configs[i]["coglet"]);
                let a = &action["args"];
                assert_eq!(a["body"], configs[i]["body"]);
                assert_eq!(a["owner"], configs[i]["coglet"]);
                assert_eq!(a["executor"], configs[i]["executor"]);
                let proof = links[i]
                    .perform(a, &configs[(i + 1) % 5]["coglet"], time)
                    .await;
                match a["kind"].as_str().unwrap() {
                    "minecraft.villager.say_local" => {
                        speeches[i] += 1;
                        let text = a["payload"]["text"].as_str().unwrap();
                        let line = LINES.iter().find(|(_, t)| *t == text).unwrap().0;
                        assert_eq!(proof["report"]["status"], "succeeded");
                        assert_eq!(proof["events"].as_array().unwrap().len(), 1);
                        let event = &proof["events"][0];
                        assert_eq!(event["op"], "villager.said");
                        assert_eq!(event["speaker"], configs[i]["body"]);
                        assert_eq!(event["text"], text);
                        // Feed the actual CraftMax Surface's confirmed nearby event.
                        next_heard[(i + 1) % 5] = Some(
                            json!({"request":event["request"],"speaker":event["speaker"],"line":line}),
                        );
                    }
                    "minecraft.villager.move" => {
                        moves[i] += 1;
                        destinations[i].push(a["payload"].clone());
                    }
                    "minecraft.villager.look" => {
                        looks[i] += 1;
                        assert_ne!(a["payload"]["target"], configs[i]["body"]);
                    }
                    other => panic!("unexpected guest effect {other}"),
                }
            }
        }
        for i in 0..5 {
            if next_heard[i].is_some() {
                heard[i] = next_heard[i].take();
            }
        }
    }
    for i in 0..5 {
        assert_eq!(speeches[i], 3, "per-villager rolling turn cap");
        assert!(moves[i] > 2);
        assert!(looks[i] > 1);
        destinations[i].sort_by_key(|v| v.to_string());
        destinations[i].dedup();
        assert!(destinations[i].len() > 1);
        let memory = guests[i]
            .file(MEMORY)
            .expect("guest persisted coglet-memory");
        let rows = memory["records"].as_array().unwrap();
        assert!(rows.len() >= 2);
        for r in rows {
            assert_eq!(r["provenance"]["owner_principal"], configs[i]["coglet"]);
            assert_eq!(
                r["provenance"]["scope"],
                format!("village:{}", configs[i]["body"].as_str().unwrap())
            );
            assert!(
                r["text"]
                    .as_str()
                    .unwrap()
                    .starts_with(configs[(i + 4) % 5]["body"].as_str().unwrap())
            );
        }
        let stop = json!({"source":configs[i]["surface"],"seq":100,"logical_time":40_000_000,"kind":"village.shutdown","correlation_id":format!("{:032x}",100),"payload":{}});
        let r = guests[i].step(40_000_000, vec![stop], None);
        assert!(calls(&r, "emit").is_empty());
        assert!(calls(&r, "llm").is_empty());
        let memory_before = guests[i].file(MEMORY);
        let late = pending[i].take().map(|p| {
            reply(
                &configs[i],
                &p,
                101,
                41_000_000,
                json!({"landmark":0,"line":"welcome"}),
            )
        });
        let r = guests[i].step(
            41_000_000,
            vec![observe(&configs[i], 101, 41_000_000, None)],
            late,
        );
        assert!(calls(&r, "emit").is_empty());
        assert!(calls(&r, "llm").is_empty());
        assert_eq!(guests[i].file(MEMORY), memory_before);
        assert_eq!(guests[i].file(STATE).unwrap()["stopped"], true);
        assert_eq!(guests[i].file(LOOP).unwrap()["pending"], Value::Null);
        guests[i].replay();
    }
    for link in links {
        link.close().await;
    }
    println!(
        "five real WASM instances: speeches={speeches:?}, moves={moves:?}, looks={looks:?}; isolated memory and shutdown verified"
    );
}
#[test]
fn forged_observation_duplicate_sequence_and_invalid_model_plan_fail_closed() {
    let (wasm, fixture) = fixtures();
    let c = config(0);
    let mut guest = Guest::new(&c, &wasm, &fixture);
    let mut forged = observe(&c, 0, 1, None);
    forged["source"] = config(1)["coglet"].clone();
    let r = guest.step(1, vec![forged], None);
    assert!(calls(&r, "llm").is_empty());
    assert!(calls(&r, "emit").is_empty());
    let r = guest.step(2, vec![observe(&c, 1, 2, None)], None);
    let p = calls(&r, "llm").pop().unwrap();
    let r = guest.step(3, vec![observe(&c, 1, 3, None)], None);
    assert!(calls(&r, "llm").is_empty());
    assert!(calls(&r, "emit").is_empty());
    let r = guest.step(
        4,
        vec![observe(&c, 2, 4, None)],
        Some(reply(
            &c,
            &p,
            3,
            4,
            json!({"landmark":999,"line":"unreviewed prose"}),
        )),
    );
    assert!(calls(&r, "emit").is_empty());
    assert_eq!(guest.file(LOOP).unwrap()["stats"]["plans_rejected"], 1);
}

#[tokio::test]
async fn private_click_uses_current_binding_without_persisting_or_broadcasting_player_identity() {
    let (wasm, fixture) = fixtures();
    let mut c = config(0);
    let link = custody::VillageLink::new(&mut c).await;
    let mut guest = Guest::new(&c, &wasm, &fixture);
    let mut first = observe(&c, 1, 1_000_000, None);
    first["payload"]["click"] = json!({"player":"p_private_visitor", "click":"one-click"});
    let r = guest.step(1_000_000, vec![first.clone()], None);
    let initial_look = calls(&r, "emit");
    assert_eq!(initial_look.len(), 1);
    assert_eq!(initial_look[0]["args"]["kind"], "minecraft.villager.look");
    assert_eq!(
        initial_look[0]["args"]["payload"]["target"],
        "p_private_visitor"
    );
    link.perform(&initial_look[0]["args"], &config(1)["coglet"], 1_000_000)
        .await;
    let pending = calls(&r, "llm").pop().unwrap();
    assert!(!pending.to_string().contains("private_visitor"));
    first["seq"] = json!(2);
    first["payload"]["sequence"] = json!(2);
    first["logical_time"] = json!(1_200_000);
    let answer = reply(
        &c,
        &pending,
        2,
        1_200_000,
        json!({"landmark":0,"line":"welcome"}),
    );
    let r = guest.step(1_200_000, vec![first], Some(answer));
    let actions = calls(&r, "emit");
    assert_eq!(actions.len(), 2);
    let speech = actions
        .iter()
        .find(|a| a["args"]["kind"] == "minecraft.villager.say")
        .unwrap();
    assert_eq!(speech["args"]["payload"]["player"], "p_private_visitor");
    assert_eq!(speech["args"]["payload"]["click"], "one-click");
    for action in &actions {
        let result = link
            .perform(&action["args"], &config(1)["coglet"], 1_200_000)
            .await;
        assert!(result["events"].as_array().unwrap().is_empty());
    }
    for path in [MEMORY, LOOP, STATE] {
        assert!(
            !guest
                .file(path)
                .unwrap_or(Value::Null)
                .to_string()
                .contains("private_visitor")
        );
    }
    guest.replay();
    link.close().await;
}
