//! Keep the durable host attempt write outside the trusted-local guest clock.
//! The pinned runtime admits before writing its begin record. Re-admission after
//! that write creates a fresh instance with the same budgets, code and input;
//! no guest code runs during admission and no effects are retried.
use coglet_runtime::{Engine, EngineReport, StepHost};
use serde_json::Value;

pub(super) struct GuestEngine<'a, E: Engine>(pub &'a mut E);

#[cfg(test)]
mod tests {
    use super::*;
    use coglet_runtime::{ContractProfile, Snapshot};
    use serde_json::json;
    use std::time::{Duration, Instant};

    struct Probe {
        admissions: usize,
        executions: usize,
        admitted: Instant,
        refuse: bool,
    }
    impl Engine for Probe {
        fn admit(&mut self, _: &Value, _: &StepHost) -> super::super::Result<()> {
            self.admissions += 1;
            self.admitted = Instant::now();
            if self.refuse {
                Err("pin changed".into())
            } else {
                Ok(())
            }
        }
        fn execute(&mut self, _: &Value, _: &mut StepHost) -> super::super::Result<EngineReport> {
            self.executions += 1;
            assert!(self.admitted.elapsed() < Duration::from_millis(50));
            Ok(EngineReport {
                usage: json!({}),
                failure: None,
            })
        }
    }
    #[test]
    fn host_delay_is_excluded_but_readmission_refusal_never_executes() {
        let inputs = json!({"budgets":{},"events":[],"step":0,"logical_time":0,"seed":7});
        let mut host = StepHost::new(
            Snapshot::new(Default::default()).unwrap(),
            Default::default(),
            &inputs,
            ContractProfile::Surface01,
        );
        let mut probe = Probe {
            admissions: 0,
            executions: 0,
            admitted: Instant::now(),
            refuse: false,
        };
        GuestEngine(&mut probe).admit(&inputs, &host).unwrap();
        std::thread::sleep(Duration::from_millis(60));
        GuestEngine(&mut probe).execute(&inputs, &mut host).unwrap();
        assert_eq!((probe.admissions, probe.executions), (2, 1));
        probe.refuse = true;
        assert!(GuestEngine(&mut probe).execute(&inputs, &mut host).is_err());
        assert_eq!(probe.executions, 1);
    }
}

impl<E: Engine> Engine for GuestEngine<'_, E> {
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
