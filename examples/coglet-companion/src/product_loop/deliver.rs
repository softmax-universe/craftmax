//! An event that the active turn is waiting on must never be dropped silently: the turn would
//! stay busy with no action and no reply.
use crate::{Result, daemon::Api};
use serde_json::{Value, json};
use std::future::Future;

const LOST_REPLY: &str = "I hit an internal error and stopped that request. Please ask again.";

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
    let outcome = json!({"source":outcome["source"],"truncated":true,"result":{
        "status":outcome["result"]["status"],"code":outcome["result"]["code"],
        "note":"","evidence":{"truncated":true}}});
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
    send(fallback(kind, &payload)).await.map(|_| ())
}

pub(super) async fn event(api: &Api, source: &str, kind: &str, turn: Value, payload: Value) {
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
    // Release the turn, then say why.
    if let Err(error) = api
        .product_event(crate::guests::USER, "host.cancel", turn.clone(), json!({}))
        .await
    {
        eprintln!("could not release the stalled turn: {error}");
    }
    if let Ok(mut t) = api.telemetry.lock() {
        match t.notice(
            &format!("lost:{}", turn.as_str().unwrap_or_default()),
            LOST_REPLY,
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
        assert_eq!(sent[1]["request_id"], "r1");
        assert_eq!(sent[1]["retryable"], false);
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
        assert_eq!(sent[1]["action_id"], "a1");
        let slim: Value = serde_json::from_str(sent[1]["outcome_json"].as_str().unwrap()).unwrap();
        assert_eq!(slim["source"], "adapter");
        assert_eq!(slim["result"]["status"], "done");
        assert!(slim["result"]["evidence"].get("cells").is_none());
    }
}
