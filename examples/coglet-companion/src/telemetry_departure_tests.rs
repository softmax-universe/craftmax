//! Departure is local roster loss, not death or connection loss.
use super::*;

fn roster(t: &mut Telemetry) {
    t.connected = true;
    t.session = json!("session");
    for body in ["h_pip", "h_dot"] {
        t.wire(&json!({"method":"body.appeared","params":{"body":body}}));
        t.wire(&state(body, 20));
    }
    t.select("h_pip").unwrap();
    t.product = json!({"active":{"correlation":"turn","flight":{"id":"action"}}});
    t.binding = json!({"turn":"turn","body":"h_pip","session":"session",
        "owner":t.state["data"]["owner"]});
    assert!(t.action_authorized(&json!("action")));
}

fn state(body: &str, hp: u32) -> Value {
    json!({"method":"mc.state","params":{"body":body,"data":{"hp":hp,
        "owner":{"player":"owner","online":true,"stop_epoch":"s",
        "presence_epoch":"p","delegation_epoch":"d"}}}})
}

fn depart(t: &mut Telemetry, body: &str) {
    t.wire(&json!({"method":"body.departed","params":{"body":body,
        "seq":1,"at":"2026-12-30T00:00:00Z","data":{"server":"other"}}}));
}

#[test]
fn selected_departure_retires_authority_and_reappearance_needs_fresh_state() {
    let root = tempfile::tempdir().unwrap();
    let shared = Telemetry::open(root.path()).unwrap();
    let mut t = shared.lock().unwrap();
    roster(&mut t);
    t.chat("reply", "cogent", "Committed reply").unwrap();
    let history = t.overview().unwrap()["chat"].clone();
    let product = t.product.clone();
    let old = t.ingress_fence().unwrap();
    depart(&mut t, "h_pip");
    assert_eq!(t.bodies, json!([{"body":"h_dot"}]));
    assert!(t.selected.is_null());
    assert!(t.state.is_null());
    assert!(t.binding.is_null());
    assert!(!t.states.contains_key("h_pip"));
    assert!(t.selection_epoch > old["epoch"].as_u64().unwrap());
    assert!(t.ingress_fence().is_err());
    assert!(!t.action_authorized(&json!("action")));
    assert!(t.select("h_pip").is_err());
    assert!(t.connected);
    assert_eq!(t.session, "session");
    assert_eq!(t.overview().unwrap()["chat"], history);
    assert_eq!(t.product, product);

    t.wire(&state("h_pip", 1));
    assert!(!t.states.contains_key("h_pip"));
    assert!(t.state.is_null());
    assert!(t.selected.is_null());
    t.select("h_dot").unwrap();
    assert_eq!(t.state["data"]["hp"], 20);

    t.wire(&json!({"method":"body.appeared","params":{"body":"h_pip"}}));
    t.select("h_pip").unwrap();
    assert!(t.state.is_null());
    assert!(t.binding.is_null());
    assert!(t.ingress_fence().is_err());
    t.wire(&state("h_pip", 19));
    assert_eq!(t.state["data"]["hp"], 19);
    assert!(!Telemetry::custody_matches(
        &old,
        &t.ingress_fence().unwrap()
    ));
    assert!(t.binding.is_null());
    assert!(!t.action_authorized(&json!("action")));
}

#[test]
fn unselected_departure_preserves_sibling_selection_and_binding() {
    let root = tempfile::tempdir().unwrap();
    let shared = Telemetry::open(root.path()).unwrap();
    let mut t = shared.lock().unwrap();
    roster(&mut t);
    let before = t.ingress_fence().unwrap();
    let state = t.state.clone();
    let binding = t.binding.clone();
    depart(&mut t, "h_dot");
    assert_eq!(t.bodies, json!([{"body":"h_pip"}]));
    assert!(!t.states.contains_key("h_dot"));
    assert_eq!(t.selected, "h_pip");
    assert_eq!(t.state, state);
    assert_eq!(t.binding, binding);
    assert_eq!(t.ingress_fence().unwrap(), before);
    assert!(t.action_authorized(&json!("action")));
    t.wire(&self::state("h_dot", 1));
    assert!(!t.states.contains_key("h_dot"));
    t.wire(&json!({"method":"body.appeared","params":{"body":"h_dot"}}));
    t.select("h_dot").unwrap();
    assert!(t.state.is_null());
    assert!(t.binding.is_null());
}
