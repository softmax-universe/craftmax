//! Offline regression tests for skill evidence and lookup isolation.
use super::*;
use crate::operations::is_memory_lookup;

#[test]
fn lookups_are_readonly_not_execution() {
    for op in ["kb.search", "kb.read", "skill.search", "skill.read"] {
        assert!(is_memory_lookup(op));
        assert!(is_readonly_lookup(op));
    }
    assert!(is_readonly_lookup("mc.query"));
    assert!(!is_memory_lookup("mc.query"));
    for op in ["skill.run", "factory.request", "mc.place"] {
        assert!(!is_readonly_lookup(op));
    }
    assert!(validation::query_only(&[
        ("skill.read", json!({})),
        ("skill.search", json!({}))
    ]));
    assert!(!validation::query_only(&[("skill.run", json!({}))]));
}

#[test]
fn compact_all_has_no_schema_evidence_even_for_recent_receipts() {
    let raw=json!({"op":"skill.read","args_json":"{\"id\":\"architecture/build_cabin\"}","outcome":{"source":"memory/skills","result":{"status":"done","evidence":{"params_schema":{"secret":"x".repeat(9000)}}}}}).to_string();
    let rows = vec![raw; 12];
    let compact = receipts::compact_all(&rows);
    assert_eq!(compact.len(), rows.len());
    for row in compact {
        assert!(row.len() < 400);
        assert!(!row.contains("params_schema"));
    }
}

#[test]
fn skill_receipt_sources_and_construction_evidence() {
    let outcome = json!({"source":"actor","result":{"status":"done","evidence":{"changed":[{"pos":{"x":1,"y":64,"z":2},"to":"minecraft:oak_planks"}]}}});
    assert!(receipts::valid_source_status("skill.run", false, &outcome));
    assert!(!receipts::valid_source_status(
        "skill.read",
        false,
        &outcome
    ));
    for op in ["skill.read", "skill.search"] {
        assert!(receipts::valid_source_status(
            op,
            false,
            &json!({"source":"memory/skills","result":{"status":"done"}})
        ));
    }
    let mut row = json!({"op":"skill.run","verified":true,"outcome":outcome});
    assert!(status::constructed(&row));
    assert_eq!(
        requirements::confirmed_blocks(&row),
        vec!["minecraft:oak_planks"]
    );
    let (mut builds, mut evicted) = (vec![], vec![]);
    world_memory::remember(
        &mut builds,
        &mut evicted,
        "test",
        "build cabin",
        "skill.run",
        "{\"id\":\"architecture/build_cabin\"}",
        &outcome,
    );
    assert_eq!(builds.len(), 1);
    assert_eq!(builds[0]["bounds"]["min"]["x"], 1);
    row["verified"] = json!(false);
    assert!(!status::constructed(&row));
    assert!(requirements::confirmed_blocks(&row).is_empty());
}

#[test]
fn skill_rules_have_distinct_identities() {
    let guard = fast_policy::Guard::default();
    let a = guard
        .predict("skill.run", "{\"id\":\"movement/dance_bob\"}")
        .unwrap()
        .unwrap();
    let b = guard
        .predict("skill.run", "{\"id\":\"architecture/build_cabin\"}")
        .unwrap()
        .unwrap();
    assert_eq!(a.rule, "skill.run:movement/dance_bob");
    assert_ne!(a.rule, b.rule);
}
#[test]
fn excavation_is_not_construction_after_compaction() {
    let row = json!({"op":"skill.run","verified":true,"outcome":{"source":"actor","result":{"status":"done","evidence":{"changed":[{"pos":{"x":1,"y":64,"z":2},"to":"minecraft:air"}]}}}});
    assert!(!status::constructed(&row));
    let mut rows = vec![row.to_string(); 20];
    receipts::compact_evidence(&mut rows);
    let compact: Value = serde_json::from_str(&rows[0]).unwrap();
    assert!(!status::constructed(&compact));
}
