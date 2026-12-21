use super::*;
#[test]
fn all_restores_bound_eviction_before_sampling() {
    let changes: Vec<Value> = (0..100)
        .map(|x| json!({"pos":{"x":x,"y":2,"z":0},"from":"minecraft:stone","to":"minecraft:air"}))
        .collect();
    let bounds = restored_bounds(&changes);
    let outcome = actor_outcome(
        "done",
        Some("undo_last"),
        json!({"evict_bounds":bounds,"changed":select_changed(changes)}),
    );
    assert_eq!(
        outcome["result"]["evidence"]["evict_bounds"]["max"]["x"],
        99
    );
    assert!(
        outcome["result"]["evidence"]["changed"]
            .as_array()
            .unwrap()
            .len()
            <= 12
    );
    assert!(outcome.to_string().len() < 1024);
}
