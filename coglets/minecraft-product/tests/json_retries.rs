//! Offline authored decisions; no model/provider or Minecraft world is used.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::PLANNER;
use serde_json::{Value, json};

fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
fn send(h: &mut MemoryHost, raw: &str) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":raw}), &"1".repeat(32)).unwrap();
}
fn semantic(h: &mut MemoryHost) {
    send(h, &json!({"action":{"skill":"uninstalled","args_json":"{}"}}).to_string());
}
fn refused(h: &MemoryHost) -> bool {
    h.actions.iter().any(|a| a.capability == "product.report" && a.args["status"].as_text() == Some("refused"))
}

#[test]
fn syntax_retries_survive_two_semantic_rejections_and_recover() {
    let mut h = MemoryHost::default(); h.request();
    semantic(&mut h); semantic(&mut h);
    let actions = h.actions.len();
    let malformed = "{\"actions\":[{\"skill\":\"come\",\"args_json\":\"{}\"]}";
    for n in 1..=2 {
        send(&mut h, malformed);
        assert_eq!(h.models.len(), 3 + n);
        assert_eq!(h.actions.len(), actions, "invalid JSON cannot dispatch or speak");
        let s = state(&h);
        assert_eq!(s["active"]["validation_errors"].as_array().unwrap().len(), 2);
        assert_eq!(s["active"]["syntax_errors"], n);
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["plan_syntax_error"]["reason"].as_str().unwrap().contains("Decision:"));
    }
    send(&mut h, &json!({"action":{"skill":"come","args_json":"{}"}}).to_string());
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert_eq!(state(&h)["active"]["syntax_errors"], 0);
    assert_eq!(state(&h)["active"]["validation_errors"], json!([]));
    assert!(!refused(&h));
}

#[test]
fn syntax_budget_is_bounded_and_does_not_erase_semantic_budget() {
    for semantic_last in [false, true] {
        let mut h = MemoryHost::default(); h.request();
        semantic(&mut h); semantic(&mut h);
        send(&mut h, "{bad"); send(&mut h, "{bad");
        if semantic_last { semantic(&mut h); } else { send(&mut h, "{bad"); }
        assert_eq!(h.models.len(), 5);
        assert!(refused(&h));
        let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
        let reason = report.args["reason"].as_text().unwrap();
        assert!(reason.contains(if semantic_last { "uninstalled" } else { "Decision:" }));
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    }
}

#[test]
fn syntax_retry_respects_max_rounds_and_old_checkpoint_defaults() {
    let mut h = MemoryHost::default(); h.request();
    let mut s = state(&h);
    s["active"]["rounds"] = json!(64);
    s["active"].as_object_mut().unwrap().remove("syntax_errors");
    s["active"].as_object_mut().unwrap().remove("syntax_error");
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&s).unwrap());
    send(&mut h, "{bad");
    assert_eq!(h.models.len(), 1);
    assert!(refused(&h));
}
