//! In-game owner chat (`mc.heard`) enters the same fenced ingress as typed Deck chat.
use super::{Api, Command};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex, atomic::Ordering},
    time::Duration,
};
use tokio::{sync::mpsc, time::Instant};

/// The product guest refuses a larger text or snapshot.
const MAX_BYTES: usize = 4096;
const QUEUED: usize = 8;
const REMEMBERED: usize = 64;
const PAUSED: &str = "I'm paused, so I ignored that. Press Resume in the Deck.";
const NOT_SELECTED: &str = "Another helper is selected, so I ignored that. Pick me in the Deck.";
/// One message naming several helpers arrives as one event per body, in any order.
const SAME_MESSAGE: Duration = Duration::from_millis(500);
const NOTICE_EVERY: Duration = Duration::from_secs(10);

/// What the delayed notices share with the observe loop.
#[derive(Default)]
struct Notices {
    /// Owner lines that named the selected helper, and when.
    handled: VecDeque<(Instant, String)>,
    last: Option<Instant>,
}

pub(crate) struct Heard {
    api: Api,
    /// One consumer keeps utterances in order without blocking the observe loop.
    tx: mpsc::Sender<Command>,
    seen: VecDeque<String>,
    /// Ignored events already considered for a notice; never affects admission.
    ignored: VecDeque<String>,
    notices: Arc<Mutex<Notices>>,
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
            ignored: VecDeque::new(),
            notices: Default::default(),
        }
    }

    pub(crate) fn admit(&mut self, params: &Value) {
        let paused = self.api.paused.load(Ordering::SeqCst);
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
        let (fence, session, why) = {
            let Ok(t) = self.api.telemetry.lock() else {
                return;
            };
            // Paper also reports delegates' speech; only the owner may command.
            let (Some(body), Some(player)) = (params["body"].as_str(), data["player"].as_str())
            else {
                return;
            };
            let selected = params["body"] == t.selected;
            let owner = &t.state["data"]["owner"]["player"];
            if !paused && selected {
                if *owner != player {
                    return;
                }
                // Named here, so the other helpers stay quiet even if the fence fails.
                if let Ok(mut notices) = self.notices.lock() {
                    if notices.handled.len() == REMEMBERED {
                        notices.handled.pop_front();
                    }
                    notices.handled.push_back((Instant::now(), text.to_owned()));
                }
                let Ok(fence) = t.ingress_fence() else {
                    return;
                };
                (Some(fence), t.session.clone(), None)
            } else {
                // Only the addressed helper's owner, who is also the selected one's.
                if !t.owned_by(body, player)
                    || (owner.is_string() && *owner != player)
                    || (!paused && !t.selected.is_string())
                {
                    return;
                }
                let why = if paused { PAUSED } else { NOT_SELECTED };
                (None, t.session.clone(), Some((body.to_owned(), why)))
            }
        };
        // A redelivered event keeps its identity, and so its turn.
        let identity = json!([session, params["body"], params["seq"], params["at"]]);
        let turn = coglet_runtime::digest(identity.to_string().as_bytes())[..32].to_owned();
        if let Some((body, why)) = why {
            if !self.seen.contains(&turn) && !self.ignored.contains(&turn) {
                remember(&mut self.ignored, turn);
                self.tell(body, why, text.to_owned());
            }
            return;
        }
        let Some(fence) = fence else {
            return;
        };
        if self.seen.contains(&turn) {
            return;
        }
        remember(&mut self.seen, turn.clone());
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

    /// One fixed, adapter-moderated line from the addressed helper. Never retried.
    fn tell(&self, body: String, line: &'static str, text: String) {
        let Some(fabric) = self.api.fabric.clone() else {
            return;
        };
        let notices = self.notices.clone();
        let heard_at = Instant::now();
        tokio::spawn(async move {
            if line == NOT_SELECTED {
                tokio::time::sleep(SAME_MESSAGE).await;
            }
            {
                let Ok(mut notices) = notices.lock() else {
                    return;
                };
                let handled = line == NOT_SELECTED
                    && notices
                        .handled
                        .iter()
                        .any(|(at, said)| *said == text && *at + SAME_MESSAGE >= heard_at);
                if handled || notices.last.is_some_and(|at| at.elapsed() < NOTICE_EVERY) {
                    return;
                }
                notices.last = Some(Instant::now());
            }
            let params = json!({"body":body,"args":{"text":line},"deadline_s":5});
            if let Err(error) = fabric.call("mc.reply".into(), params).await {
                eprintln!("could not tell the owner why chat was ignored: {error}");
            }
        });
    }
}

fn remember(queue: &mut VecDeque<String>, turn: String) {
    if queue.len() == REMEMBERED {
        queue.pop_front();
    }
    queue.push_back(turn);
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
