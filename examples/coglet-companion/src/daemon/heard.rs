//! In-game owner chat (`mc.heard`) enters the same fenced ingress as typed Deck chat.
use super::{Api, Command};
use serde_json::{Value, json};
use std::{collections::VecDeque, sync::atomic::Ordering};
use tokio::sync::mpsc;

/// The product guest refuses a larger text or snapshot.
const MAX_BYTES: usize = 4096;
const QUEUED: usize = 8;
const REMEMBERED: usize = 64;

pub(crate) struct Heard {
    api: Api,
    /// One consumer keeps utterances in order without blocking the observe loop.
    tx: mpsc::Sender<Command>,
    seen: VecDeque<String>,
}

impl Heard {
    pub(crate) fn new(api: Api) -> Self {
        let (tx, mut rx) = mpsc::channel(QUEUED);
        let owner = api.clone();
        tokio::spawn(async move {
            while let Some(command) = rx.recv().await {
                // Refusals reach the event stream from the owner thread. Never retried.
                let _ = owner.submit(command).await;
            }
        });
        Self {
            api,
            tx,
            seen: VecDeque::new(),
        }
    }

    pub(crate) fn admit(&mut self, params: &Value) {
        if self.api.paused.load(Ordering::SeqCst) {
            return;
        }
        let data = &params["data"];
        let text: String = data["text"]
            .as_str()
            .unwrap_or_default()
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        let text = text.trim();
        if text.is_empty() || text.len() > MAX_BYTES {
            return;
        }
        let fence = {
            let Ok(t) = self.api.telemetry.lock() else {
                return;
            };
            // Paper also reports delegates' speech; only the owner may command.
            if params["body"] != t.selected
                || !data["player"].is_string()
                || data["player"] != t.state["data"]["owner"]["player"]
            {
                return;
            }
            let Ok(fence) = t.ingress_fence() else {
                return;
            };
            fence
        };
        // A redelivered event keeps its identity, and so its turn.
        let identity = json!([
            fence["session"],
            params["body"],
            params["seq"],
            params["at"]
        ]);
        let turn = coglet_runtime::digest(identity.to_string().as_bytes())[..32].to_owned();
        if self.seen.contains(&turn) {
            return;
        }
        if self.seen.len() == REMEMBERED {
            self.seen.pop_front();
        }
        self.seen.push_back(turn.clone());
        let _ = self.tx.try_send(Command::Ingress {
            turn,
            steer_turn: None,
            allow_new: true,
            allow_steer: true,
            text: text.to_owned(),
            fence,
            source: Some("text".into()),
            timing: None,
            heard: Some(json!({"owner_snapshot":data["owner_snapshot"]})),
        });
    }
}

/// Chat carries the gaze captured when it was said; a later cached one never replaces it.
pub(super) fn owner_snapshot(metadata: &Value, state: &Value) -> Option<String> {
    let heard = &metadata["heard"];
    if heard.is_object() {
        let snapshot = &heard["owner_snapshot"];
        return Some(snapshot)
            .filter(|s| s.is_object())
            .map(Value::to_string)
            .filter(|s| s.len() <= MAX_BYTES);
    }
    state
        .pointer("/data/owner/snapshot")
        .filter(|s| s.is_object())
        .map(Value::to_string)
}

#[cfg(test)]
#[path = "heard_tests.rs"]
mod tests;
