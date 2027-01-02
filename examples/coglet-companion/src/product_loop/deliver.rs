//! An event that the active turn is waiting on must never be dropped silently: the turn would
//! stay busy with no action and no reply.
use crate::{Result, daemon::Api};
use serde_json::{Value, json};
use std::{future::Future, time::Instant};

const LOST_REPLY: &str = "I hit an internal error and stopped that request. Please ask again.";
const STUCK_REPLY: &str = "I hit an internal error and couldn't confirm that I stopped. Please press Stop, then ask again.";

/// Reports the finished operation to an open Hub turn, then hands its receipt to the guest.
pub(super) async fn receipt(api: &Api, action: &Value, outcome: Value, started: Instant) {
    let op = match action["capability"].as_str() {
        Some("factory.request") => "factory.request",
        _ => action["args"]["op"].as_str().unwrap_or_default(),
    };
    let turn = action["correlation_id"].clone();
    api.face
        .step(&turn, op, failure(&outcome), Some(started.elapsed()));
    let outcome = super::compact_receipt(outcome).to_string();
    let payload = json!({"action_id":action["id"],"outcome_json":outcome});
    event(api, super::BODY, "body.receipt", turn, payload).await;
}

/// The code of an operation that did not finish as `done`. Never its note or reason.
fn failure(outcome: &Value) -> Option<&str> {
    let status = super::program::receipt_status(outcome).filter(|s| *s != "done")?;
    let code = outcome
        .pointer("/result/result/code")
        .or_else(|| outcome.pointer("/result/code"))
        .and_then(Value::as_str);
    Some(
        code.filter(|c| crate::daemon::face::is_code(c))
            .unwrap_or(status),
    )
}

/// Stand-in for a rejected event: same identity and status, none of the bulk.
fn fallback(kind: &str, payload: &Value) -> Value {
    if kind == "model.result" {
        return json!({"request_id":payload["request_id"],
            "error":"model decision could not be applied","retryable":false});
    }
    let outcome: Value = payload["outcome_json"]
        .as_str()
        .and_then(|raw| serde_json::from_str(raw).ok())
        .unwrap_or_default();
    let original = &outcome["result"]["evidence"];
    let mut evidence = json!({"truncated":true});
    // Skipped must stay distinct from done, as in `compact_receipt`.
    if original["skipped"]
        .as_array()
        .is_some_and(|s| !s.is_empty())
    {
        evidence["skipped"] = json!([{"code":"truncated"}]);
    }
    // Small facts the guest needs in order to accept or interpret the receipt.
    for key in [
        "fill_skipped",
        "ticket_id",
        "requested_capability",
        "installed_skill_id",
    ] {
        if let Some(value) = original.get(key) {
            evidence[key] = value.clone();
        }
    }
    let outcome = json!({"source":outcome["source"],"truncated":true,"result":{
        "status":outcome["result"]["status"],"code":outcome["result"]["code"],
        "note":"","evidence":evidence}});
    json!({"action_id":payload["action_id"],"outcome_json":outcome.to_string()})
}

async fn deliver<F, Fut>(kind: &str, payload: Value, mut send: F) -> Result<()>
where
    F: FnMut(Value) -> Fut,
    Fut: Future<Output = Result<Value>>,
{
    let Err(error) = send(payload.clone()).await else {
        return Ok(());
    };
    eprintln!("product guest rejected {kind}: {error}");
    // A transient host failure must not cost the full evidence.
    if send(payload.clone()).await.is_ok() {
        return Ok(());
    }
    send(fallback(kind, &payload)).await.map(|_| ())
}

pub(crate) async fn event(api: &Api, source: &str, kind: &str, turn: Value, payload: Value) {
    let delivered = deliver(kind, payload, |payload| {
        api.product_event(source, kind, turn.clone(), payload)
    })
    .await;
    let Err(error) = delivered else {
        return;
    };
    eprintln!("product guest rejected the {kind} fallback: {error}");
    let waiting = api
        .telemetry
        .lock()
        .is_ok_and(|t| t.product["active"]["correlation"] == turn);
    if !waiting {
        return;
    }
    // Release the turn and halt the body as Stop does, then say what happened.
    let body = api
        .telemetry
        .lock()
        .ok()
        .and_then(|t| t.binding["body"].as_str().map(str::to_owned));
    api.skill_cancel
        .send_modify(|generation| *generation = generation.wrapping_add(1));
    let released = api
        .product_event(crate::guests::USER, "host.cancel", turn.clone(), json!({}))
        .await;
    if let Err(error) = &released {
        eprintln!("could not release the stalled turn: {error}");
    }
    let halted = match (&api.fabric, body) {
        (Some(fabric), Some(body)) => fabric
            .call(
                "mc.stop".into(),
                json!({"body":body,"args":{},"deadline_s":5}),
            )
            .await
            .is_ok_and(|receipt| {
                let ack = receipt
                    .pointer("/result/result")
                    .unwrap_or(&receipt["result"]);
                ack["status"] == "done"
            }),
        _ => true,
    };
    let reply = if released.is_ok() && halted {
        LOST_REPLY
    } else {
        STUCK_REPLY
    };
    if let Ok(mut t) = api.telemetry.lock() {
        match t.notice(
            &format!("lost:{}", turn.as_str().unwrap_or_default()),
            reply,
        ) {
            Ok(frame) => {
                let _ = api.events.send(frame);
            }
            Err(error) => eprintln!("could not record the stalled turn reply: {error}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejected_model_result_is_replaced_by_a_terminal_error() {
        let mut sent = vec![];
        let payload = json!({"request_id":"r1","decision_json":"{}"});
        deliver("model.result", payload, |p| {
            sent.push(p);
            let first = sent.len() == 1;
            async move {
                if first {
                    Err("over budget".into())
                } else {
                    Ok(Value::Null)
                }
            }
        })
        .await
        .unwrap();
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[1], sent[0], "the original is retried first");
    }

    #[test]
    fn model_result_fallback_is_a_terminal_error() {
        let slim = fallback(
            "model.result",
            &json!({"request_id":"r1","decision_json":"{}"}),
        );
        assert_eq!(slim["request_id"], "r1");
        assert_eq!(slim["retryable"], false);
        assert!(slim.get("decision_json").is_none());
    }

    #[test]
    fn receipt_fallback_keeps_skipped_and_factory_identity() {
        let outcome = json!({"source":"factory","result":{"status":"done","evidence":{
            "skipped":[{"code":"out_of_reach"}],"ticket_id":"t1","installed_skill_id":"a/b",
            "requested_capability":"dance","blocks":[1]}}});
        let slim = fallback(
            "body.receipt",
            &json!({"action_id":"a1","outcome_json":outcome.to_string()}),
        );
        let slim: Value = serde_json::from_str(slim["outcome_json"].as_str().unwrap()).unwrap();
        let evidence = &slim["result"]["evidence"];
        assert_eq!(evidence["skipped"], json!([{"code":"truncated"}]));
        assert_eq!(evidence["ticket_id"], "t1");
        assert_eq!(evidence["installed_skill_id"], "a/b");
        assert_eq!(evidence["requested_capability"], "dance");
        assert!(evidence.get("blocks").is_none());
    }

    #[tokio::test]
    async fn rejected_receipt_keeps_identity_and_reports_double_failure() {
        let mut sent = vec![];
        let outcome = json!({"source":"adapter","result":{"status":"done","code":"queried",
            "evidence":{"cells":[1,2,3]}}});
        let payload = json!({"action_id":"a1","outcome_json":outcome.to_string()});
        let result = deliver("body.receipt", payload, |p| {
            sent.push(p);
            async { Err("over budget".into()) }
        })
        .await;
        assert!(result.is_err());
        assert_eq!(sent.len(), 3);
        assert_eq!(sent[2]["action_id"], "a1");
        let slim: Value = serde_json::from_str(sent[2]["outcome_json"].as_str().unwrap()).unwrap();
        assert_eq!(slim["source"], "adapter");
        assert_eq!(slim["result"]["status"], "done");
        assert!(slim["result"]["evidence"].get("cells").is_none());
    }
}
