mod common;
use coglet_guest_rust::HostError;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, ID, PLANNER, USER};
use serde_json::{Value, json};

const INBOX: &str = "/data/inbox.jsonl";
const STATE: &str = "/data/minecraft-product.json";
fn corr() -> String {
    "1".repeat(32)
}
fn state(host: &MemoryHost) -> Value {
    serde_json::from_slice(&host.files[STATE]).unwrap()
}
fn message(index: u64, source: &str, kind: &str, payload: Value) -> Value {
    json!({"index":index,"id":format!("{:032x}",index + 100),"sender":source,
        "event":{"source":source,"kind":kind,"seq":index+100,"logical_time":100,
        "correlation_id":corr(),"payload":payload}})
}
fn append(host: &mut MemoryHost, message: &Value) {
    let bytes = host.files.entry(INBOX.into()).or_default();
    bytes.extend(serde_json::to_vec(message).unwrap());
    bytes.push(b'\n');
}
fn notify(host: &mut MemoryHost, message: &Value) -> Result<(), HostError> {
    host.event(
        ID,
        "runtime.inbox",
        json!({"index":message["index"],"id":message["id"]}),
        message["event"]["correlation_id"].as_str().unwrap(),
    )
}
fn reply(index: u64, request: &str, decision: Value) -> Value {
    message(
        index,
        PLANNER,
        "llm.reply",
        json!({"request_id":request,"status":"succeeded",
        "output":{"text":decision.to_string()}}),
    )
}
fn action() -> Value {
    json!({"skill":"query","args_json":"{\"what\":\"inventory\"}"})
}

#[test]
fn native_action_receipt_and_reply_preserve_adapter_result_and_reopen_cursor() {
    let mut host = MemoryHost::default();
    let request = host.request();
    let first = reply(0, &request, json!({"action":action()}));
    append(&mut host, &first);
    notify(&mut host, &first).unwrap();
    let flight = host
        .actions
        .iter()
        .find(|entry| entry.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    assert_eq!(state(&host)["inbox_cursor"], 1);
    let receipt = json!({"source":"adapter","result":{"status":"done","code":"queried",
        "evidence":{"items":[{"item":"minecraft:stone","count":7}]}},"truncated":false});
    let second = message(
        1,
        BODY,
        "action.outcome",
        json!({"id":flight,"correlation_id":corr(),
        "status":"succeeded","result":receipt}),
    );
    append(&mut host, &second);
    notify(&mut host, &second).unwrap();
    assert_eq!(host.models.len(), 2);
    let prompt: Value =
        serde_json::from_str(host.models[1].input["prompt"].as_text().unwrap()).unwrap();
    let retained: Value =
        serde_json::from_str(prompt["adapter_receipts_json"][0].as_str().unwrap()).unwrap();
    assert_eq!(retained["outcome"], receipt);
    let request = host.models[1].id.clone();
    let mut reopened = MemoryHost::default();
    reopened.files = host.files.clone();
    notify(&mut reopened, &first).unwrap();
    notify(&mut reopened, &second).unwrap();
    assert!(reopened.actions.is_empty() && reopened.models.is_empty());
    let third = reply(2, &request, json!({"reply":"You have seven stone."}));
    append(&mut reopened, &third);
    notify(&mut reopened, &third).unwrap();
    assert!(
        reopened
            .actions
            .iter()
            .any(|entry| entry.capability == "face.say")
    );
    assert_eq!(state(&reopened)["inbox_cursor"], 3);
    assert!(state(&reopened)["active"].is_null());
    notify(&mut reopened, &third).unwrap();
    assert_eq!(
        reopened
            .actions
            .iter()
            .filter(|entry| entry.capability == "face.say")
            .count(),
        1
    );
    assert_eq!(
        reopened.files[INBOX],
        host.files[INBOX]
            .iter()
            .copied()
            .chain(serde_json::to_vec(&third).unwrap())
            .chain([b'\n'])
            .collect::<Vec<_>>()
    );
}

#[test]
fn native_identity_and_correlation_are_checked_without_committing_cursor() {
    for tamper in [
        "wake_source",
        "sender",
        "source",
        "both",
        "wake_id",
        "line_index",
        "request",
        "turn",
        "wake_turn",
        "kind",
        "gap",
    ] {
        let mut host = MemoryHost::default();
        let request = host.request();
        let mut retained = reply(0, &request, json!({"action":action()}));
        match tamper {
            "sender" => retained["sender"] = json!(BODY),
            "source" => retained["event"]["source"] = json!(BODY),
            "both" => {
                retained["sender"] = json!(USER);
                retained["event"]["source"] = json!(USER);
            }
            "line_index" => retained["index"] = json!(1),
            "request" => retained["event"]["payload"]["request_id"] = json!("2".repeat(32)),
            "turn" => retained["event"]["correlation_id"] = json!("2".repeat(32)),
            "kind" => retained["event"]["kind"] = json!("model.result"),
            _ => {}
        }
        append(&mut host, &retained);
        let before = host.files[STATE].clone();
        let effects = host.actions.len();
        let wake_turn = "3".repeat(32);
        let result = host.event(if tamper == "wake_source" { PLANNER } else { ID }, "runtime.inbox",
            json!({"index":if tamper == "gap" { 1 } else { 0 },
                "id":if tamper == "wake_id" { json!("f".repeat(32)) } else { retained["id"].clone() }}),
            if tamper == "wake_turn" { &wake_turn } else { retained["event"]["correlation_id"].as_str().unwrap() });
        assert!(result.is_err(), "{tamper}");
        assert_eq!(host.files[STATE], before, "{tamper}");
        assert_eq!(host.actions.len(), effects, "{tamper}");
        assert_eq!(host.models.len(), 1);
    }
}

#[test]
fn native_model_failure_retries_only_explicit_nested_true() {
    for retry in [json!(true), json!(false), Value::Null, json!("true")] {
        let mut host = MemoryHost::default();
        let request = host.request();
        let mut error = json!({"code":"unavailable","message":"offline"});
        if !retry.is_null() {
            error["retryable"] = retry.clone();
        }
        let retained = message(
            0,
            PLANNER,
            "llm.reply",
            json!({"request_id":request,
            "status":"failed","error":error,"retryable":true}),
        );
        append(&mut host, &retained);
        notify(&mut host, &retained).unwrap();
        assert_eq!(
            host.models.len(),
            if retry == true { 2 } else { 1 },
            "{retry}"
        );
        assert_eq!(state(&host)["inbox_cursor"], 1);
        if retry != true {
            assert!(state(&host)["settled"].is_object());
        }
    }
}

#[test]
fn body_identity_ids_and_correlation_are_checked() {
    for tamper in [
        "sender",
        "source",
        "both",
        "id",
        "payload_turn",
        "event_turn",
    ] {
        let mut host = MemoryHost::default();
        let request = host.request();
        host.plan(&request, action());
        let flight = host
            .actions
            .iter()
            .find(|entry| entry.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let mut retained = message(
            0,
            BODY,
            "action.outcome",
            json!({"id":flight,"correlation_id":corr(),
            "status":"succeeded","result":{"source":"adapter","result":{"status":"done"}}}),
        );
        match tamper {
            "sender" => retained["sender"] = json!(PLANNER),
            "source" => retained["event"]["source"] = json!(PLANNER),
            "both" => {
                retained["sender"] = json!(PLANNER);
                retained["event"]["source"] = json!(PLANNER);
            }
            "id" => retained["event"]["payload"]["id"] = json!("2".repeat(32)),
            "payload_turn" => {
                retained["event"]["payload"]["correlation_id"] = json!("2".repeat(32))
            }
            "event_turn" => retained["event"]["correlation_id"] = json!("2".repeat(32)),
            _ => unreachable!(),
        }
        append(&mut host, &retained);
        let before = host.files[STATE].clone();
        let effects = host.actions.len();
        assert!(notify(&mut host, &retained).is_err(), "{tamper}");
        assert_eq!(host.files[STATE], before);
        assert_eq!(host.actions.len(), effects);
    }
}

#[test]
fn native_transport_success_never_becomes_adapter_success() {
    for payload in [
        json!({"status":"succeeded","result":{"status":"done"}}),
        json!({"status":"succeeded","result":{"source":"adapter","result":{"status":"rejected","code":"not_in_claim"}}}),
        json!({"status":"failed","error":{"code":"unavailable","message":"lost","retryable":true}}),
        json!({"status":"expired","error":{"code":"deadline_exceeded","message":"late","retryable":false}}),
        json!({"status":"cancelled","error":{"code":"cancelled","message":"stop","retryable":false}}),
    ] {
        let mut host = MemoryHost::default();
        let request = host.request();
        let place = json!({"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"});
        host.event(
            PLANNER,
            "model.result",
            json!({"request_id":request,
            "decision_json":json!({"actions":[place,place]}).to_string()}),
            &corr(),
        )
        .unwrap();
        let flight = host
            .actions
            .iter()
            .find(|entry| entry.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let mut outcome = payload;
        outcome["id"] = json!(flight);
        outcome["correlation_id"] = json!(corr());
        let expected = if outcome["status"] == "succeeded" {
            outcome["result"].clone()
        } else {
            outcome.clone()
        };
        let retained = message(0, BODY, "action.outcome", outcome);
        append(&mut host, &retained);
        notify(&mut host, &retained).unwrap();
        assert_eq!(
            host.actions
                .iter()
                .filter(|entry| entry.capability == "minecraft.act")
                .count(),
            1
        );
        assert!(
            !host
                .actions
                .iter()
                .any(|entry| entry.capability == "product.report"
                    && entry.args.get("status").and_then(|value| value.as_text()) == Some("done"))
        );
        let checkpoint = state(&host);
        let job = if checkpoint["active"].is_object() {
            &checkpoint["active"]
        } else {
            &checkpoint["settled"]
        };
        let evidence: Value = serde_json::from_str(job["receipts"][0].as_str().unwrap()).unwrap();
        assert_eq!(evidence["outcome"], expected);
    }
}

#[test]
fn native_cursor_does_not_share_direct_event_sequence_fences() {
    let mut host = MemoryHost::default();
    let request = host.request();
    host.event(
        PLANNER,
        "model.result",
        json!({"request_id":request,"error":"offline","retryable":true}),
        &corr(),
    )
    .unwrap();
    let request = host.models.last().unwrap().id.clone();
    let mut first = reply(0, &request, json!({"action":action()}));
    first["event"]["seq"] = json!(1);
    append(&mut host, &first);
    notify(&mut host, &first).unwrap();
    let flight = host
        .actions
        .iter()
        .find(|entry| entry.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let second = message(
        1,
        BODY,
        "action.outcome",
        json!({"id":flight,"correlation_id":corr(),
        "status":"succeeded","result":{"source":"adapter","result":{"status":"done"}}}),
    );
    append(&mut host, &second);
    notify(&mut host, &second).unwrap();
    let request = host.models.last().unwrap().id.clone();
    host.event(
        PLANNER,
        "model.result",
        json!({"request_id":request,
        "decision_json":json!({"action":action()}).to_string()}),
        &corr(),
    )
    .unwrap();
    let flight = host
        .actions
        .iter()
        .rfind(|entry| entry.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    host.event(
        BODY,
        "body.receipt",
        json!({"action_id":flight,
        "outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),
        &corr(),
    )
    .unwrap();
    assert_eq!(host.models.len(), 4);
    let request = host.models.last().unwrap().id.clone();
    host.event(
        PLANNER,
        "model.result",
        json!({"request_id":request,
        "decision_json":json!({"reply":"Inventory checked."}).to_string()}),
        &corr(),
    )
    .unwrap();
    assert!(state(&host)["active"].is_null());
    assert_eq!(state(&host)["inbox_cursor"], 2);
}

#[test]
fn failed_native_decode_does_not_consume_cursor() {
    let mut host = MemoryHost::default();
    let request = host.request();
    let mut retained = reply(0, &request, json!({"action":action()}));
    retained["event"]["payload"]["output"]["text"] = Value::Null;
    append(&mut host, &retained);
    let before = host.files[STATE].clone();
    assert!(notify(&mut host, &retained).is_err());
    assert_eq!(host.files[STATE], before);
    let corrected = reply(0, &request, json!({"action":action()}));
    host.files.remove(INBOX);
    append(&mut host, &corrected);
    notify(&mut host, &corrected).unwrap();
    assert_eq!(state(&host)["inbox_cursor"], 1);
}
