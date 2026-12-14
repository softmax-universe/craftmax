//! Shared in-memory host for the offline policy tests.
#![allow(dead_code)]
use coglet_guest_rust::{Action, Context, Event, Host, HostError, LlmRequest, Operation};
use craftmax_minecraft_product::{PLANNER, USER, wake};
use serde_json::{Value, json};
use std::collections::BTreeMap;
#[derive(Default)]
pub struct MemoryHost {
    pub files: BTreeMap<String, Vec<u8>>,
    pub actions: Vec<Action>,
    pub models: Vec<LlmRequest>,
    step: u64,
}
impl Host for MemoryHost {
    fn call(&mut self, op: Operation, bytes: &[u8]) -> i32 {
        match op {
            Operation::Emit => self
                .actions
                .push(coglet_types::decode_typed("common::action", bytes).unwrap()),
            Operation::Llm => self
                .models
                .push(coglet_types::decode_typed("abi::llm-request", bytes).unwrap()),
            _ => panic!("unexpected host operation"),
        }
        0
    }
    fn read_file(&mut self, p: &str) -> Result<Option<Vec<u8>>, HostError> {
        Ok(self.files.get(p).cloned())
    }
    fn write_file(&mut self, p: &str, raw: &[u8]) -> Result<(), HostError> {
        self.files.insert(p.into(), raw.to_vec());
        Ok(())
    }
}
impl MemoryHost {
    pub fn event(
        &mut self,
        source: &str,
        kind: &str,
        payload: Value,
        corr: &str,
    ) -> Result<(), HostError> {
        self.step += 1;
        let e: Event =
            serde_json::from_value(json!({"source":source,"kind":kind,"payload":payload,
            "seq":self.step,"logical_time":self.step,"correlation_id":corr}))
            .unwrap();
        wake(&mut Context::new(self, e.seq, e.logical_time, 7), &[e])
    }
    pub fn request(&mut self) -> String {
        self.event(
            USER,
            "user.request",
            json!({"intent":"please come beside me, then tell me when you arrive"}),
            &"1".repeat(32),
        )
        .unwrap();
        self.models.last().unwrap().id.clone()
    }
    pub fn plan(&mut self, req: &str, action: Value) {
        self.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,
            "decision_json":json!({"reply":"I'm coming over.","action":action}).to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
    }
}
