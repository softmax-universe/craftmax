use crate::Result;
use coglet_runtime::{ContractProfile, TrustedExtensionCatalog, digest};
use serde_json::{Value, json};

pub const PRODUCT: &str = "coglet:9999999999999999999999999999999999999999999999999999999999999999";
pub const BODY: &str = "surface:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
pub const OPS: [&str; 4] = ["minecraft.act", "face.say", "product.report", "product.thought"];

fn text(max: u64) -> Value {
    json!({"op":"intersection","items":[{"op":"primitive","name":"tstr"},{"op":"size","min":0,"max":max}]})
}
fn number() -> Value {
    json!({"op":"range","min":0,"max":u64::MAX})
}
fn record(fields: Vec<(&str, Value, bool)>) -> Value {
    json!({"op":"record","fields":fields.into_iter().map(|(name,kind,optional)|json!({"name":name,"type":kind,"optional":optional})).collect::<Vec<_>>()})
}
pub fn artifacts() -> Vec<Value> {
    let empty = record(vec![]);
    let progress = record(vec![("done", number(), false), ("total", number(), false), ("unit", text(80), false), ("phase", text(80), false)]);
    [
        ("minecraft", vec![("act", record(vec![("op",text(128),false),("args_json",text(65536),false)]), record(vec![("outcome_json",text(262144),false)]))]),
        ("face", vec![("say",record(vec![("text",text(16384),false)]),empty.clone())]),
        ("product", vec![
            ("report",record(vec![("status",text(80),false),("rounds",number(),false),("receipts",number(),false),("mission",text(80),false),("intent",text(4096),false),("intent_status",text(80),false),("progress",progress,false)]),empty.clone()),
            ("thought",record(vec![("text",text(16384),false)]),empty),
        ]),
    ].into_iter().map(|(namespace, ops)| {
        let mut rules = serde_json::Map::new();
        let mut schemas = serde_json::Map::new();
        let mut operations = serde_json::Map::new();
        for (name, input, output) in ops {
            let uri = format!("https://craftmax.dev/runtime/{namespace}#{name}");
            rules.insert(name.into(), input);
            rules.insert(format!("{name}-out"),output);
            schemas.insert(uri.clone(),json!(name));
            schemas.insert(format!("{uri}-out"),json!(format!("{name}-out")));
            operations.insert(format!("{namespace}.{name}"),json!({"entry":format!("{namespace}.target"),"direction":"action","input":uri,"output":format!("{uri}-out"),"resources":[],"single_owner":true}));
        }
        json!({"version":1,"namespace":namespace,"entries":{format!("{namespace}.target"):[]},"operations":operations,"rules":rules,"schemas":schemas})
    }).collect()
}
pub fn catalog() -> Result<TrustedExtensionCatalog> {
    TrustedExtensionCatalog::compose(artifacts().into_iter().map(|artifact| {
        let raw = serde_json::to_vec(&artifact).map_err(|e| e.to_string())?;
        TrustedExtensionCatalog::from_pinned_bytes_with_profile(&raw,&digest(&raw),ContractProfile::Surface02)
    }).collect::<Result<Vec<_>>>()?)
}
