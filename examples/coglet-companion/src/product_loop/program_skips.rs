//! Bounded summaries of definitively refused work, never of uncertain effects.
use super::*;

#[derive(Default)]
pub(in crate::product_loop) struct SkippedWork {
    count: usize,
    samples: Vec<Value>,
}
impl SkippedWork {
    pub(in crate::product_loop) fn observe(
        &mut self,
        inner: &Value,
        op: &str,
        args: &Value,
    ) -> bool {
        let Some(code) = inner["evidence"]["skipped_step"].as_str() else {
            return false;
        };
        self.count += 1;
        if self.samples.len() < 2 {
            // Bounds describe a skipped parcel, not a claim that every cell was unreachable.
            let bounds: serde_json::Map<String, Value> = ["x", "y", "z", "x2", "y2", "z2"]
                .into_iter()
                .filter_map(|k| args.get(k).map(|v| (k.into(), v.clone())))
                .collect();
            self.samples
                .push(json!({"op": op, "code": code, "bounds": bounds}));
        }
        true
    }
    pub(in crate::product_loop) fn finish(&self, mut outcome: Value) -> Value {
        if self.count == 0 {
            return outcome;
        }
        if outcome["result"]["status"] == "done" {
            outcome["result"]["status"] = json!("needs_help");
            outcome["result"]["code"] = json!("skipped_unreachable");
        }
        let ev = &mut outcome["result"]["evidence"];
        ev["skipped_steps"] = json!(self.count);
        ev["skipped_work"] = json!(self.samples);
        ev["skipped_work_truncated"] = json!(self.count > self.samples.len());
        bound_actor_outcome(&mut outcome);
        outcome
    }
}
