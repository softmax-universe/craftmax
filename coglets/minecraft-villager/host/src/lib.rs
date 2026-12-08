//! Offline native-engine harness. These fixtures do not enroll production authority.
use coglet_runtime::{NativeEngine, Runtime, digest};
use serde_json::{Value, json};

pub struct Guest {
    runtime: Runtime,
    engine: NativeEngine,
    wasm: Vec<u8>,
    setup: Value,
    pub records: Vec<Value>,
    inbox: String,
    inbox_count: u64,
    pub files: Value,
}
impl Guest {
    pub fn new(config: &Value, wasm: &[u8], fixture: &Value) -> Self {
        let mut setup = fixture.clone();
        setup["initial_files"]["/code/bin/step.wasm"] = json!(hex::encode(wasm));
        let raw = hex::decode(
            setup["initial_files"]["/code/build/provenance.cbor"]
                .as_str()
                .unwrap(),
        )
        .unwrap();
        let mut provenance: Value = coglet_types::decode_profile(&raw)
            .unwrap()
            .deserialized()
            .unwrap();
        assert_eq!(provenance["version"], "0.1");
        provenance["rewritten_sha256"] = json!(digest(wasm));
        setup["initial_files"]["/code/build/provenance.cbor"] = json!(hex::encode(
            coglet_types::encode_profile(&coglet_types::Value::serialized(&provenance).unwrap())
                .unwrap()
        ));
        setup["initial_files"]["/code/villager.json"] =
            json!(hex::encode(serde_json::to_vec(config).unwrap()));
        setup["manifest"]["id"] = config["coglet"].clone();
        setup["manifest"]["subscriptions"] = json!(["village.observe", "village.shutdown"]);
        setup["manifest"]["exclusive_outputs"] = json!([]);
        setup["manifest"]["required_capabilities"] = json!(["intent.request", "llm.complete"]);
        setup["manifest"]["budgets"] = json!({"compute":200000000,"compute_mode":"wamr-2.4.3-fast-cumulative-v1","memory_pages":256,"wall_time_us":5000000,"max_events":16,"host_bytes":16000000});
        let runtime = Runtime::from_fixture(&setup).unwrap();
        let engine = NativeEngine::new(
            wasm.to_vec(),
            &setup["manifest"]["budgets"],
            32000000,
            262144,
        )
        .unwrap();
        Self {
            runtime,
            engine,
            wasm: wasm.to_vec(),
            files: setup["initial_files"].clone(),
            setup,
            records: vec![],
            inbox: String::new(),
            inbox_count: 0,
        }
    }
    /// Replies enter the real runtime append-only inbox and pending-request ledger.
    pub fn step(&mut self, time: u64, mut events: Vec<Value>, reply: Option<Value>) -> Value {
        let n = self.records.len();
        let mut inputs = self.setup["inputs"].clone();
        inputs["coglet"] = self.setup["manifest"]["id"].clone();
        inputs["step"] = json!(n);
        inputs["logical_time"] = json!(time);
        inputs["seed"] = json!(17);
        inputs["budgets"] = self.setup["manifest"]["budgets"].clone();
        inputs["grants"] = json!(["intent.request", "llm.complete"]);
        inputs["previous"] = self
            .records
            .last()
            .map(|r| r["record_hash"].clone())
            .unwrap_or(Value::Null);
        inputs["boundary"] = json!([]);
        if let Some(event) = reply {
            let before = if self.inbox.is_empty() {
                Value::Null
            } else {
                json!(hex::encode(self.inbox.as_bytes()))
            };
            let id = format!("{:032x}", 10000 + self.inbox_count);
            let row =
                json!({"index":self.inbox_count,"id":id,"sender":event["source"],"event":event});
            self.inbox.push_str(&serde_json::to_string(&row).unwrap());
            self.inbox.push('\n');
            inputs["boundary"] = json!([{"actor":event["source"],"ticket":null,"target":inputs["coglet"],"audit_id":id,"method":"hub.inbox","path":"/data/inbox.jsonl","before":before,"after":hex::encode(self.inbox.as_bytes())}]);
            events.insert(0,json!({"source":inputs["coglet"],"seq":n,"logical_time":time,"kind":"runtime.inbox","payload":{"index":self.inbox_count,"id":id},"correlation_id":event["correlation_id"]}));
            self.inbox_count += 1;
        }
        inputs["events"] = json!(events);
        let result = self.runtime.step(&inputs, &mut self.engine).unwrap();
        let record = result["journal"].clone();
        assert_eq!(record["status"], "committed", "{record}");
        assert!(record["usage"]["compute"].as_u64().unwrap() > 0);
        self.files = record["output_files"].clone();
        self.records.push(record.clone());
        record
    }
    pub fn replay(&self) {
        let mut runtime = Runtime::from_fixture(&self.setup).unwrap();
        let budgets = &self.setup["manifest"]["budgets"];
        let mut engine = NativeEngine::new(self.wasm.clone(), budgets, 32000000, 262144).unwrap();
        assert_eq!(
            runtime.replay(&self.records, &mut engine).unwrap().len(),
            self.records.len()
        );
    }
    pub fn file(&self, path: &str) -> Option<Value> {
        self.files[path]
            .as_str()
            .map(|h| serde_json::from_slice(&hex::decode(h).unwrap()).unwrap())
    }
}
