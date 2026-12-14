//! Interrupted live admission must not leave an unscored recipe usable.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

fn recipe(description: &str) -> Value {
    json!({"id":"learned_dance","description":description,
        "steps":[{"skill":"goto","args_json":"{\"x\":1,\"y\":70,\"z\":1}"}]})
}
fn send(h: &mut MemoryHost, kind: &str, payload: Value) {
    h.event(USER, kind, payload, &"1".repeat(32)).unwrap();
}
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
#[test]
fn cancel_reverts_trial_after_reopen_and_preserves_committed_recipe() {
    for previous in [None, Some(recipe("previous"))] {
        let mut h = MemoryHost::default();
        if let Some(p) = &previous {
            send(&mut h, "factory.patch", json!({"recipe_json":p.to_string()}));
        }
        send(&mut h, "factory.patch", json!({"recipe_json":recipe("candidate").to_string(),"trial":true}));
        assert!(state(&h)["factory_trial"].is_array());
        assert!(h.event(USER, "user.request", json!({"intent":"dance"}), &"2".repeat(32)).is_err());
        // Recreate host from durable files, as after process loss.
        let mut reopened = MemoryHost::default();
        reopened.files = h.files.clone();
        let e: coglet_guest_rust::Event = serde_json::from_value(json!({
            "source":USER,"kind":"host.cancel","payload":{},"seq":100,
            "logical_time":100,"correlation_id":"1".repeat(32)})).unwrap();
        craftmax_minecraft_product::wake(
            &mut coglet_guest_rust::Context::new(&mut reopened, 100, 100, 7), &[e]).unwrap();
        let s = state(&reopened);
        assert!(s["factory_trial"].is_null());
        assert_eq!(s["learned"], previous.clone().map(|p| json!([p])).unwrap_or(json!([])));
        if let Some(p) = previous {
            let installed: Value = serde_json::from_slice(&reopened.files["/data/factory-install.json"]).unwrap();
            assert_eq!(installed, p);
        } else {
            assert!(reopened.files["/data/factory-install.json"].is_empty());
        }
    }
}
#[test]
fn commit_makes_passed_trial_survive_cancel() {
    let mut h = MemoryHost::default();
    send(&mut h, "factory.patch", json!({"recipe_json":recipe("candidate").to_string(),"trial":true}));
    send(&mut h, "factory.commit", json!({}));
    send(&mut h, "host.cancel", json!({}));
    assert_eq!(state(&h)["learned"], json!([recipe("candidate")]));
}
