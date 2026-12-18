//! Owner-thread observation sync: a `body.receipt` must never be reduced before
//! the newest selected-body `mc.state` has reached the product guest.
use super::{Owner, Result};
use crate::product_loop::normalized_observation_key;
use serde_json::{Value, json};

const MAX_WIRE_BYTES: usize = 16384;
const ZERO_CORRELATION: &str = "00000000000000000000000000000000";

/// Key of the last `world.observation` the product guest is known to have seen.
#[derive(Default)]
pub(super) struct Tracker {
    last_emitted: Option<String>,
}

impl Tracker {
    pub(super) fn reset(&mut self) {
        self.last_emitted = None;
    }

    pub(super) fn record(&mut self, epoch: u64, state: &Value) {
        self.last_emitted = Some(normalized_observation_key(epoch, state));
    }

    /// Record a dispatched observation only when it carries the live state verbatim.
    pub(super) fn record_if_live(&mut self, wire: &Value, epoch: u64, live: &Value) {
        if wire["method"] == "mc.state" && !live.is_null() && wire["params"] == *live {
            self.record(epoch, live);
        } else {
            // A queued observation may predate an owner-thread receipt flush.
            // Once dispatched it replaces the guest's state, so the live key is
            // no longer evidence that the guest still holds the live observation.
            self.reset();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queued_stale_observation_invalidates_receipt_flush_key() {
        let live = json!({"body":"h_pip","seq":2,"data":{"pos":{"x":5151}}});
        let stale = json!({"body":"h_pip","seq":1,"data":{"pos":{"x":1}}});
        let mut tracker = Tracker::default();
        // Receipt B flushes the live state synchronously.
        tracker.record(7, &live);
        let live_key = normalized_observation_key(7, &live);
        assert_eq!(tracker.last_emitted.as_deref(), Some(live_key.as_str()));
        // The mailbox then delivers A, captured before that receipt flush.
        tracker.record_if_live(&json!({"method":"mc.state","params":stale}), 7, &live);
        // The next receipt must not skip B: the guest most recently saw A.
        assert_ne!(tracker.last_emitted.as_deref(), Some(live_key.as_str()));
        tracker.record_if_live(&json!({"method":"mc.state","params":live}), 7, &live);
        assert_eq!(tracker.last_emitted.as_deref(), Some(live_key.as_str()));
    }
}

impl Owner {
    /// Dispatch the live selected-body observation ahead of a receipt when the guest
    /// has not yet seen it. Runs on the single-threaded owner loop, so no event can
    /// interleave between the observation and the receipt that follows.
    pub(super) fn flush_before_receipt(&mut self) -> Result<()> {
        let pending = {
            let t = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
            if t.product["active"].is_null()
                || t.selected.is_null()
                || t.state["body"] != t.selected
            {
                return Ok(());
            }
            let key = normalized_observation_key(t.selection_epoch, &t.state);
            if self.obs_sync.last_emitted.as_deref() == Some(key.as_str()) {
                return Ok(());
            }
            let wire = crate::observation::wire(&t.state);
            (wire.len() <= MAX_WIRE_BYTES).then_some((key, wire))
        };
        let Some((key, wire)) = pending else {
            return Ok(());
        };
        match self.dispatch_product_event(
            crate::guests::WORLD,
            "world.observation",
            &json!(ZERO_CORRELATION),
            &json!({"wire_json": wire}),
        ) {
            Ok(_) => {
                self.obs_sync.last_emitted = Some(key);
                Ok(())
            }
            Err(err) => {
                self.obs_sync.reset();
                Err(err)
            }
        }
    }
}
