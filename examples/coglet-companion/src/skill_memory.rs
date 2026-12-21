//! Thin host admission for the pinned durable memory guest. The SDK owns all
//! index validation; this pre-flight never mutates the committed index or inbox.
use super::*;
use coglet_memory::index::{Index, IndexedRecord, MAX_TERM_BYTES};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WriteEnvelope {
    version: u32,
    command: WriteCommand,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum WriteCommand {
    Write {
        record: IndexedRecord,
        expected_revision: Option<u64>,
    },
}

pub(super) fn preflight(index: &Index, payload: Value) -> Result<Value> {
    let envelope: WriteEnvelope = serde_json::from_value(payload).map_err(|e| e.to_string())?;
    if envelope.version != 1 {
        return Err("unsupported skill memory version".into());
    }
    let WriteCommand::Write {
        mut record,
        expected_revision,
    } = envelope.command;
    // Match the SDK's ASCII-alphanumeric token boundaries. Preserve short
    // tokens verbatim and UTF-8 separators; never cut a multibyte code point.
    let mut text = String::new();
    let mut token_bytes = 0;
    for ch in record.text.chars() {
        if ch.is_ascii_alphanumeric() {
            token_bytes += 1;
            if token_bytes <= MAX_TERM_BYTES {
                text.push(ch);
            }
        } else {
            token_bytes = 0;
            text.push(ch);
        }
    }
    if text.len() > 384 {
        return Err("skill memory text exceeds 384 bytes".into());
    }
    record.text = text;
    let mut dry_run = index.clone();
    dry_run
        .write_local(record.clone(), expected_revision)
        .map_err(|e| format!("skill write rejected: {e:?}"))?;
    Ok(
        json!({"version":1,"command":{"op":"write","record":record,"expected_revision":expected_revision}}),
    )
}

pub(super) fn record(skill: &crate::skills::Skill) -> Result<Value> {
    let id = skill.id();
    let name = id
        .strip_prefix("factory/")
        .ok_or("factory skill id required")?;
    if name.is_empty()
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("invalid factory skill name".into());
    }
    let prefix = format!("factory {name} | ");
    let suffix = format!(" | digest={}", skill.digest());
    let available = 384usize
        .checked_sub(prefix.len() + suffix.len())
        .ok_or("skill name too long")?;
    let description = skill.recipe["description"].as_str().unwrap_or("");
    let mut end = available.min(description.len());
    while !description.is_char_boundary(end) {
        end -= 1;
    }
    Ok(
        json!({"version":1,"command":{"op":"write","expected_revision":null,"record":{
            "id":id,"text":format!("{prefix}{}{suffix}",&description[..end]),"revision":1,
            "provenance":{"origin":"local","source_id":"factory","source_generation":1,"owner_principal":"owner","scope":"skills"}
        }}}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn payload(text: String, revision: u64, expected: Option<u64>) -> Value {
        json!({"version":1,"command":{"op":"write","record":{"id":"factory/test","text":text,"revision":revision,"provenance":{"origin":"local","source_id":"factory","source_generation":1,"owner_principal":"owner","scope":"skills"}},"expected_revision":expected}})
    }
    #[test]
    fn skills_guest_migrates_and_restores_committed_projection() {
        let root = tempfile::tempdir().unwrap();
        let blobs = tempfile::tempdir().unwrap();
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills");
        let sentinel = root.path().join("existing.wal");
        std::fs::write(&sentinel, b"preserved").unwrap();
        let mut host = crate::inbox::Host::new().unwrap();
        // Existing roots acquire only the missing skills receiver.
        host.provision(root.path(), "skills", false).unwrap();
        assert_eq!(std::fs::read(&sentinel).unwrap(), b"preserved");
        let mut store = crate::skills::Store::at(blobs.path().to_owned(), &source).unwrap();
        let ops = json!([
            "mc.query",
            "mc.goto",
            "mc.place",
            "mc.fill_area",
            "mc.clear_area",
            "mc.dig"
        ]);
        let (mut skill, code) = store.code("architecture/build_bridge", &ops).unwrap();
        skill.recipe["id"] = json!("factory/restart");
        let index = host.skills_index(root.path()).unwrap();
        assert!(preflight(&index, payload("rejected".into(), 2, None)).is_err());
        let invalid = preflight(&index, payload("plain text".into(), 1, None)).unwrap();
        assert!(validate_projection(&index, &invalid, &mut store).is_err());
        assert_eq!(
            host.skills_index(root.path()).unwrap().encode().unwrap(),
            index.encode().unwrap()
        );
        let accepted = preflight(&index, record(&skill).unwrap()).unwrap();
        // Bundled content may already exist under this digest.
        store.admit_blobs(&skill, code.as_bytes()).unwrap();
        validate_projection(&index, &accepted, &mut store).unwrap();
        host.event(root.path(), "skills", json!({"source":crate::guests::USER,
            "kind":"memory.command","seq":1,"logical_time":1,"correlation_id":"11111111111111111111111111111111",
            "payload":accepted})).unwrap();
        drop(host);
        let mut host = crate::inbox::Host::new().unwrap();
        host.provision(root.path(), "skills", false).unwrap();
        let index = host.skills_index(root.path()).unwrap();
        let mut restored = crate::skills::Store::at(blobs.path().to_owned(), &source).unwrap();
        restored.refresh(&index).unwrap();
        assert!(restored.read("factory/restart", &ops).is_ok());
        assert_eq!(restored.code("factory/restart", &ops).unwrap().1, code);
        assert_eq!(std::fs::read(&sentinel).unwrap(), b"preserved");
    }
    #[test]
    fn preflight_uses_sdk_revision_rules_and_does_not_mutate_index() {
        let index = Index::build(1, vec![]).unwrap();
        assert!(preflight(&index, payload("build test".into(), 2, None)).is_err());
        let accepted = preflight(&index, payload("a".repeat(100), 1, None)).unwrap();
        assert_eq!(
            accepted["command"]["record"]["text"]
                .as_str()
                .unwrap()
                .len(),
            64
        );
        assert_eq!(index.encode().unwrap(), br#"{"version":1,"records":[]}"#);
        assert!(preflight(&index, payload("x ".repeat(200), 1, None)).is_err());
    }
}
// Validate the post-write catalog before any irreversible guest commit.
pub(super) fn validate_projection(
    index: &Index,
    payload: &Value,
    store: &mut crate::skills::Store,
) -> Result<()> {
    let mut projected = index.clone();
    let record =
        serde_json::from_value(payload["command"]["record"].clone()).map_err(|e| e.to_string())?;
    projected
        .write_local(record, payload["command"]["expected_revision"].as_u64())
        .map_err(|e| format!("skill write rejected: {e:?}"))?;
    let mut candidate = store.clone();
    candidate.refresh(&projected)?;
    let id = payload["command"]["record"]["id"]
        .as_str()
        .ok_or("skill id absent")?;
    let skill = candidate
        .skills
        .get(id)
        .ok_or("skill record missing validated manifest")?;
    let ops = json!(skill.required_ops);
    candidate.code(id, &ops)?;
    Ok(())
}
