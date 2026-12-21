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
    Write { record: IndexedRecord, expected_revision: Option<u64> },
}

pub(super) fn preflight(index: &Index, payload: Value) -> Result<Value> {
    let envelope: WriteEnvelope = serde_json::from_value(payload).map_err(|e| e.to_string())?;
    if envelope.version != 1 { return Err("unsupported skill memory version".into()); }
    let WriteCommand::Write { mut record, expected_revision } = envelope.command;
    // Match the SDK's ASCII-alphanumeric token boundaries. Preserve short
    // tokens verbatim and UTF-8 separators; never cut a multibyte code point.
    let mut text = String::new();
    let mut token_bytes = 0;
    for ch in record.text.chars() {
        if ch.is_ascii_alphanumeric() {
            token_bytes += 1;
            if token_bytes <= MAX_TERM_BYTES { text.push(ch); }
        } else {
            token_bytes = 0;
            text.push(ch);
        }
    }
    if text.len() > 384 { return Err("skill memory text exceeds 384 bytes".into()); }
    record.text = text;
    let mut dry_run = index.clone();
    dry_run.write_local(record.clone(), expected_revision).map_err(|e| format!("skill write rejected: {e:?}"))?;
    Ok(json!({"version":1,"command":{"op":"write","record":record,"expected_revision":expected_revision}}))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn payload(text: String, revision: u64, expected: Option<u64>) -> Value {
        json!({"version":1,"command":{"op":"write","record":{"id":"factory/test","text":text,"revision":revision,"provenance":{"origin":"local","source_id":"factory","source_generation":1,"owner_principal":"owner","scope":"skills"}},"expected_revision":expected}})
    }
    #[test]
    fn preflight_uses_sdk_revision_rules_and_does_not_mutate_index() {
        let index = Index::build(1, vec![]).unwrap();
        assert!(preflight(&index, payload("build test".into(), 2, None)).is_err());
        let accepted = preflight(&index, payload("a".repeat(100), 1, None)).unwrap();
        assert_eq!(accepted["command"]["record"]["text"].as_str().unwrap().len(), 64);
        assert_eq!(index.encode().unwrap(), br#"{"version":1,"records":[]}"#);
        assert!(preflight(&index, payload("x ".repeat(200), 1, None)).is_err());
    }
}
