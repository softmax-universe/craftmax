//! Product recipe admission: operator-owned corpus, no world dispatch.
use super::*;
use coglet_hub::gate::{
    Candidate, Gate, GateVerdict, prediction::TryPrediction, rehearsal::Episode,
};
use coglet_runtime::{NativeEngine, Runtime};

pub fn admit(recipe: Value, prediction: Option<TryPrediction>) -> Result<Value> {
    let Some(prediction) = prediction else {
        return Ok(json!({"approved":false,"reason":"MissingPrediction"}));
    };
    prediction.validate()?;
    let encoded = hex::encode(serde_json::to_string(&recipe).map_err(|e| e.to_string())?);
    let contract = json!({"id":"installed-recipe","start":"TryStart","when":[],"within_steps":1,"unless_changed":[],
        "expect":[{"reading":{"field":"installed-recipe","pointer":"/files/~1data~1factory-install.json"},"op":"Equals","value":encoded}]});
    if prediction.within_steps != 1
        || prediction.max_surprise_rate != 0
        || serde_json::to_value(&prediction.expect).map_err(|e| e.to_string())? != json!([contract])
    {
        return Ok(json!({"approved":false,"reason":"installation contract required"}));
    }
    // Data recipes do not replace Wasm. Execute the exact bundled product with
    // the proposed data as input, then independently replay via coglet-gate.
    let (setup, code) = guests::setup("product")?;
    let mut runtime = Runtime::from_fixture(&setup)?;
    let mut engine = NativeEngine::new(
        code.clone(),
        &setup["manifest"]["budgets"],
        // The product includes SDK policy/receipt verification. WAMR charges
        // module metadata and two code buffers separately from linear memory;
        // keep a bounded 32 MiB pool, matching ordinary product execution.
        33_554_432,
        65_536,
    )?;
    for (step, kind, payload) in [
        (0, "host.bootstrap", json!({})),
        (
            1,
            "factory.patch",
            json!({"recipe_json":serde_json::to_string(&recipe).map_err(|e|e.to_string())?}),
        ),
    ] {
        let event = json!({"source":guests::USER,"seq":step,"logical_time":step,"kind":kind,"payload":payload,"correlation_id":"11111111111111111111111111111111"});
        let inputs = json!({"trace_id":"0123456789abcdef0123456789abcdef","coglet":setup["manifest"]["id"],"step":step,
            "previous":runtime.records().last().map(|r|r["record_hash"].clone()).unwrap_or(Value::Null),
            "logical_time":step,"seed":7,"engine":"native","budgets":setup["manifest"]["budgets"],
            "grants":setup["manifest"]["required_capabilities"],"events":[event],"boundary":[]});
        let result = runtime
            .step(&inputs, &mut engine)
            .map_err(|error| format!("product admission recording ({kind}): {error}"))?;
        if result["journal"]["status"] != "committed" {
            return Ok(json!({"approved":false,"reason":"GuestFailure"}));
        }
    }
    let archive = runtime.export_trace(&json!("0123456789abcdef0123456789abcdef"))?;
    let gate = Gate::new(vec![Episode {
        archive,
        readings: vec![],
        expected: prediction.expect.clone(),
        // Installation metadata is replayed, not qualified as world behavior.
        world: None,
    }])?;
    let evidence = gate
        .rehearse(&code, &prediction)
        .map_err(|error| format!("product admission rehearsal: {error}"))?;
    Ok(
        match gate.admit_candidate(Candidate {
            wasm: &code,
            prediction: Some(&prediction),
            rehearsal: Some(&evidence),
        }) {
            GateVerdict::Approved(a) => {
                json!({"approved":true,"candidate":a.candidate_hash(),"corpus":a.corpus_hash(),"scorecard":a.scorecard_hash()})
            }
            GateVerdict::Rejected(f) => json!({"approved":false,"failures":f}),
        },
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    fn recipe() -> Value {
        json!({"id":"learned_dance","description":"Dance","steps":[{"skill":"goto","args_json":"{\"x\":1,\"y\":70,\"z\":1}"}]})
    }
    fn prediction(recipe: &Value) -> TryPrediction {
        serde_json::from_value(json!({"policy_version":"recipe-1","within_steps":1,"max_surprise_rate":0,
            "expect":[{"id":"installed-recipe","start":"TryStart","when":[],"within_steps":1,"unless_changed":[],
            "expect":[{"reading":{"field":"installed-recipe","pointer":"/files/~1data~1factory-install.json"},"op":"Equals",
            "value":hex::encode(serde_json::to_vec(recipe).unwrap())}]}]})).unwrap()
    }
    #[test]
    fn product_recipe_gate_executes_real_native_rehearsal() {
        let r = recipe();
        let result = admit(r.clone(), Some(prediction(&r))).unwrap();
        assert_eq!(result["approved"], true, "{result}");
        assert!(result["scorecard"].as_str().is_some_and(|s| s.len() == 64));
    }
    #[test]
    fn missing_prediction_and_broken_recipe_never_admit() {
        assert_eq!(admit(recipe(), None).unwrap()["approved"], false);
        let mut r = recipe();
        r["steps"][0]["skill"] = json!("invented");
        let result = admit(r.clone(), Some(prediction(&r))).unwrap();
        assert_eq!(result["approved"], false, "{result}");
    }
    #[test]
    fn real_product_rollback_restores_replaced_recipe() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("guests");
        std::fs::create_dir(&dir).unwrap();
        let (setup, _) = guests::setup("product").unwrap();
        drop(RuntimeService::open(&dir.join("product.wal"), &setup, 4).unwrap());
        let mut host = guests::Host::default();
        let mut seq = 0;
        let mut send = |kind: &str, payload: Value| {
            seq += 1;
            host.event(
                root.path(),
                "product",
                json!({"kind":kind,"payload":payload,"source":guests::USER,
                "seq":seq,"logical_time":seq,"correlation_id":"11111111111111111111111111111111"}),
            )
            .unwrap()
        };
        let old = serde_json::to_string(&recipe()).unwrap();
        send("factory.patch", json!({"recipe_json":old}));
        let mut changed = recipe();
        changed["description"] = json!("Replacement");
        send("factory.patch", json!({"recipe_json":changed.to_string()}));
        let restored = send(
            "factory.rollback",
            json!({"recipe_id":"learned_dance","previous_json":old}),
        );
        assert_eq!(
            restored["committed"]["journal"]["output_files"]["/data/factory-install.json"],
            hex::encode(old)
        );
        let removed = send(
            "factory.rollback",
            json!({"recipe_id":"learned_dance","previous_json":""}),
        );
        assert_eq!(
            removed["committed"]["journal"]["output_files"]["/data/factory-install.json"],
            ""
        );
    }
}
