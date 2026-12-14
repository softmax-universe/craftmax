//! Keep the durable host attempt write outside the trusted-local guest clock.
//! The pinned runtime admits before writing its begin record. Re-admission after
//! that write creates a fresh instance with the same budgets, code and input;
//! no guest code runs during admission and no effects are retried.
use coglet_runtime::{Engine, EngineReport, NativeEngine, StepHost};
use serde_json::Value;

pub(super) struct GuestEngine<'a>(pub &'a mut NativeEngine);

impl Engine for GuestEngine<'_> {
    fn metadata(&self) -> Option<Value> {
        self.0.metadata()
    }

    fn admit(&mut self, inputs: &Value, host: &StepHost) -> super::Result<()> {
        // Preserve refusal before the runtime consumes the queued event.
        self.0.admit(inputs, host)
    }

    fn execute(&mut self, inputs: &Value, host: &mut StepHost) -> super::Result<EngineReport> {
        // WAL serialization/fsync is host preparation, not guest execution.
        // NativeEngine drops the old prepared instance and repeats every pin,
        // profile and budget check before starting the unchanged guest budget.
        self.0.admit(inputs, host)?;
        self.0.execute(inputs, host)
    }
}
