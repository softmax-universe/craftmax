//! Offline contract coverage using the actual guest wake path.
use craftmax_minecraft_product::{BODY, PLANNER, Step, skill};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;
fn mapped(name: &str, args: Value) -> bool {
    skill(&Step {
        skill: name.into(),
        args_json: args.to_string(),
    })
    .is_ok()
}
#[test]
fn bounded_skill_ops() {
    for (name, args, op) in [
        (
            "skill_search",
            json!({"query":"cabin","prefix":"architecture/","limit":8}),
            "skill.search",
        ),
        (
            "skill_read",
            json!({"id":"architecture/build_cabin"}),
            "skill.read",
        ),
        (
            "skill_run",
            json!({"id":"architecture/build_cabin","params":{}}),
            "skill.run",
        ),
    ] {
        assert_eq!(
            skill(&Step {
                skill: name.into(),
                args_json: args.to_string()
            })
            .unwrap()
            .0,
            op
        );
    }
    for args in [
        json!({"limit":0}),
        json!({"limit":9}),
        json!({"limit":1.5}),
        json!({"query":"x".repeat(129)}),
        json!({"prefix":"x".repeat(49)}),
        json!({"query":null}),
        json!({"op":"mc.place"}),
    ] {
        assert!(!mapped("skill_search", args));
    }
    for id in [
        "learned_cabin",
        "../cabin",
        "Architecture/cabin",
        "a/b/c/d",
        "a/",
        "a/é",
    ] {
        assert!(!mapped("skill_read", json!({"id":id})));
        assert!(!mapped("skill_run", json!({"id":id})));
    }
    assert!(!mapped("skill_run", json!({"id":"a/b","params":[]})));
    assert!(!mapped(
        "skill_run",
        json!({"id":"a/b","params":{"x":"x".repeat(4096)}})
    ));
    assert!(!mapped("skill_read", json!({"id":"a/b","params":{}})));
}
#[test]
fn factory_install_continues_to_run_and_answer() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    h.plan(&req,json!({"skill":"request_capability","args_json":json!({"title":"Dance","requested_capability":"dance","user_intent":"dance","why_missing":"no dance skill","target_coglet":"product"}).to_string()}));
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "factory.request")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"factory","result":{"status":"done","evidence":{"installed_skill_id":"movement/dance_bob"}}}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.len(), 2);
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    let next = h.models.last().unwrap().id.clone();
    h.plan(
        &next,
        json!({"skill":"skill_run","args_json":"{\"id\":\"movement/dance_bob\"}"}),
    );
    let action = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap();
    let id = action.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}),&corr).unwrap();
    let next = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":next,"decision_json":json!({"reply":"Dance complete.","action":null,"disposition":"done","construction_required":false}).to_string()}),&corr).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_null());
    assert!(
        h.actions
            .iter()
            .any(|a| a.args.values().any(|v| v.as_text() == Some("answered")))
    );
}
#[test]
fn factory_install_preserves_pending_fast_steer() {
    use craftmax_minecraft_product::USER;
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    h.plan(&req,json!({"skill":"request_capability","args_json":json!({"title":"Dance","requested_capability":"dance","user_intent":"dance","why_missing":"no dance skill","target_coglet":"product"}).to_string()}));
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "factory.request")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text":"What are you doing?","fast_concierge":true}),
        &corr,
    )
    .unwrap();
    let fast = h.models.last().unwrap().id.clone();
    let count = h.models.len();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"factory","result":{"status":"done","evidence":{"installed_skill_id":"movement/dance_bob"}}}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.len(), count);
    h.event(PLANNER,"model.result",json!({"request_id":fast,"decision_json":json!({"steer_kind":"question","concierge_reply":"I am preparing the dance."}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    assert_eq!(h.models.len(), count + 1);
}
#[test]
fn compacted_skill_read_can_be_reread() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    let read_args = "{\"id\":\"architecture/build_cabin\"}";
    // 1. Initial skill_read succeeds and dispatches minecraft.act
    h.plan(&req, json!({"skill":"skill_read","args_json":read_args}));
    let act_id = h.actions.last().unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":act_id,"outcome_json":json!({"source":"memory/skills","result":{"status":"done","evidence":{"params_schema":{"width":"int"}}}}).to_string()}),&corr).unwrap();
    // 2. Immediate duplicate skill_read while fresh is rejected (no new minecraft.act dispatched)
    let before_actions = h.actions.len();
    let dup_req = h.models.last().unwrap().id.clone();
    h.plan(
        &dup_req,
        json!({"skill":"skill_read","args_json":read_args}),
    );
    assert_eq!(
        h.actions.len(),
        before_actions,
        "fresh skill_read duplicate must be rejected"
    );
    // 3. Push 4 distinct read-only skill_search lookups so compact_evidence evicts the skill_read evidence
    for i in 0..4 {
        let mreq = h.models.last().unwrap().id.clone();
        h.plan(
            &mreq,
            json!({"skill":"skill_search","args_json":format!("{{\"query\":\"q{i}\"}}")}),
        );
        let qid = h.actions.last().unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":qid,"outcome_json":json!({"source":"memory/skills","result":{"status":"done","evidence":{"results":[]}}}).to_string()}),&corr).unwrap();
    }
    // 4. Now the older skill_read receipt is compacted, so re-reading it must succeed and dispatch minecraft.act
    let before_reread = h.actions.len();
    let reread_req = h.models.last().unwrap().id.clone();
    h.plan(
        &reread_req,
        json!({"skill":"skill_read","args_json":read_args}),
    );
    assert_eq!(
        h.actions.len(),
        before_reread + 1,
        "compacted skill_read must be re-readable"
    );
}
