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
    use coglet_runtime::RuntimeService;
    use serde_json::json;
    use std::time::{Duration, Instant};

    struct Probe {
        admissions: usize,
        executions: usize,
        admitted: Instant,
        refuse_readmission: bool,
    }
    impl Engine for Probe {
        fn admit(&mut self, _: &Value, _: &StepHost) -> super::super::Result<()> {
            self.admissions += 1;
            self.admitted = Instant::now();
            if self.refuse_readmission && self.admissions == 2 {
                Err("pin changed".into())
            } else {
                Ok(())
            }
        }
        fn execute(&mut self, _: &Value, _: &mut StepHost) -> super::super::Result<EngineReport> {
            self.executions += 1;
            assert!(self.admitted.elapsed() < Duration::from_millis(50));
            Ok(EngineReport {
                usage: json!({"compute":0,"memory_pages":0,"wall_time_us":0,"host_bytes":0}),
                failure: None,
            })
        }
    }
    // Insert deterministic host preparation between admission and execution,
    // using the public runtime to supply a valid StepHost (its constructor is private).
    struct HostDelay(Probe);
    impl Engine for HostDelay {
        fn admit(&mut self, inputs: &Value, host: &StepHost) -> super::super::Result<()> {
            GuestEngine(&mut self.0).admit(inputs, host)?;
            std::thread::sleep(Duration::from_millis(60));
            Ok(())
        }
        fn execute(
            &mut self,
            inputs: &Value,
            host: &mut StepHost,
        ) -> super::super::Result<EngineReport> {
            GuestEngine(&mut self.0).execute(inputs, host)
        }
    }
    #[test]
    fn host_delay_is_excluded_but_readmission_refusal_never_executes() {
        let (setup, _) = crate::guests::setup("fast").unwrap();
        for refuse_readmission in [false, true] {
            let root = tempfile::tempdir().unwrap();
            let mut runtime =
                RuntimeService::open(&root.path().join("probe.wal"), &setup, 4).unwrap();
            runtime
                .enqueue(json!({"source":crate::guests::USER,"kind":"host.bootstrap",
                "seq":0,"logical_time":0,"payload":{},
                "correlation_id":"00000000000000000000000000000000"}))
                .unwrap();
            let context = json!({"trace_id":"0123456789abcdef0123456789abcdef",
                "logical_time":0,"seed":7,"budgets":setup["manifest"]["budgets"],
                "grants":setup["manifest"]["required_capabilities"],"boundary":[],
                "engine":{"build":"host-delay-probe","policy":"test-only"}});
            let mut engine = HostDelay(Probe {
                admissions: 0,
                executions: 0,
                admitted: Instant::now(),
                refuse_readmission,
            });
            let result = runtime.run_next(&context, &mut engine);
            assert_eq!(engine.0.admissions, 2);
            assert_eq!(engine.0.executions, usize::from(!refuse_readmission));
            if refuse_readmission {
                assert_eq!(result.unwrap_err(), "pin changed");
            } else {
                assert_eq!(result.unwrap().unwrap()["journal"]["status"], "committed");
            }
        }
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
