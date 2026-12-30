// behavior: creative-undo.bounded-task-retention
// behavior: creative-undo.eviction-safety
use super::*;

fn record(ledger: &mut Ledger, scope: &str, task: &str, part: &str, x: i64) {
    ledger.record(
        Capture::new(
            json!(scope),
            json!({"job":"j","task":task,"part":part}),
            &json!([{"pos":point((x,0,0)),"block":"minecraft:air"}]),
        ),
        &json!({"evidence":{"changed":[{"pos":point((x,0,0)),
            "from":"minecraft:air","to":"minecraft:stone"}]}}),
    );
}

#[test]
fn oldest_task_evicted_whole_and_new_tasks_remain_undoable() {
    let mut ledger = Ledger::default();
    for x in 0..(CAP as i64 - 2) {
        record(&mut ledger, "s", "old", "A", x);
    }
    record(&mut ledger, "s", "active", "A", 5000);
    record(&mut ledger, "s", "old", "B", 6000);
    assert_eq!(ledger.cells.len(), CAP);
    // Merging at capacity must not evict any task.
    record(&mut ledger, "s", "active", "A", 5000);
    assert_eq!(ledger.cells.len(), CAP);
    record(&mut ledger, "s", "new", "A", 7000);
    assert!(ledger.plan(&json!("s"), "j", "old", None).is_empty());
    assert_eq!(ledger.cells.len(), 2);
    assert_eq!(ledger.index.len(), 2);
    assert!(ledger.available(&json!("s"), "j", "active", Some("A")));
    ledger.set_terminal(&json!("new"), true);
    assert!(ledger.available(&json!("s"), "j", "new", None));
    assert_eq!(ledger.summary(&json!("s"))["overflow"], false);
    // Rebuilt indexes still merge and preserve attempted-write boundaries.
    record(&mut ledger, "s", "active", "A", 5000);
    assert_eq!(ledger.cells.len(), 2);
    let row = ledger.plan(&json!("s"), "j", "active", None).remove(0);
    ledger.attempt(&json!("s"), &row);
    record(&mut ledger, "s", "active", "A", 5000);
    assert_eq!(ledger.cells.len(), 3);
    assert!(!ledger.available(&json!("s"), "j", "active", Some("A")));
}

#[test]
fn eviction_does_not_erase_intervening_conflict_or_cross_scopes() {
    let mut ledger = Ledger::default();
    record(&mut ledger, "s", "old", "A", -1);
    record(&mut ledger, "s", "active", "A", 0);
    // A later write from the oldest task must still block the active undo
    // even after all cells of that oldest task leave the ledger.
    record(&mut ledger, "s", "old", "B", 0);
    record(&mut ledger, "other", "old", "A", 0);
    for x in 1..=(CAP as i64 - 4) {
        record(&mut ledger, "s", "old", "A", x);
    }
    record(&mut ledger, "s", "new", "A", 9000);
    let active = ledger.plan(&json!("s"), "j", "active", None);
    assert_eq!(active[0]["conflict"], true);
    assert!(!ledger.available(&json!("s"), "j", "active", Some("A")));
    assert!(ledger.available(&json!("other"), "j", "old", Some("A")));
    assert!(ledger.available(&json!("s"), "j", "new", Some("A")));
}

#[test]
fn oversized_task_is_fail_closed_but_does_not_lock_out_future_tasks() {
    let mut ledger = Ledger::default();
    for x in 0..=(CAP as i64) {
        record(&mut ledger, "s", "oversized", "A", x);
    }
    ledger.set_terminal(&json!("oversized"), true);
    assert!(!ledger.available(&json!("s"), "j", "oversized", None));
    assert!(!ledger.available(&json!("s"), "j", "oversized", Some("A")));
    assert_eq!(ledger.summary(&json!("s"))["overflow"], true);
    record(&mut ledger, "s", "new", "A", 9000);
    ledger.set_terminal(&json!("new"), true);
    assert!(ledger.available(&json!("s"), "j", "new", None));
    for x in 10000..(10000 + CAP as i64 - 1) {
        record(&mut ledger, "s", "new", "A", x);
    }
    assert!(ledger.plan(&json!("s"), "j", "oversized", None).is_empty());
    assert_eq!(ledger.summary(&json!("s"))["overflow"], false);
    assert!(ledger.available(&json!("s"), "j", "new", None));
    assert_eq!(ledger.cells.len(), CAP);
}
