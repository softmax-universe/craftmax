//! Factory installs legacy recipes or executable-skill metadata. Code stays in the host sandbox.
use super::*;
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    pub id: String,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default)]
    pub steps: Vec<Step>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params_schema: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub digest: Option<String>,
}
impl Recipe {
    pub fn is_script(&self) -> bool { self.kind.as_deref() == Some("script") }
    pub fn validate(&self) -> Result<(), HostError> {
        if !self.id.starts_with("learned_")
            || self.id.len() > 64
            || !self.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
            || !bounded(&self.description, 512)
        { return Err(bad()); }
        if self.is_script() {
            if !self.steps.is_empty()
                || self.target.as_deref() != Some("js-sandbox-v1")
                || !self.digest.as_deref().is_some_and(|s| s.strip_prefix("sha256:").is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())))
                || !self.params_schema.as_ref().is_some_and(|s| s.is_object() && s["type"] == "object" && s.to_string().len() <= MAX_ARGS_BYTES)
            { return Err(bad()); }
            return Ok(());
        }
        if !matches!(self.kind.as_deref(), None | Some("recipe"))
            || self.params_schema.is_some() || self.target.is_some() || self.digest.is_some()
            || self.steps.is_empty() || self.steps.len() > MAX_BATCH
        { return Err(bad()); }
        for step in &self.steps {
            let (op, _) = skill(step)?;
            if op == "factory.request" { return Err(bad()); }
        }
        Ok(())
    }
    pub fn catalog(&self, job: &Job) -> Option<Value> {
        if self.is_script() {
            Some(json!({"id":self.id,"description":self.description,"params_schema":self.params_schema,
                "target":self.target,"digest":self.digest,"op":"learned.script"}))
        } else if self.steps.iter().all(|s| skill(s).is_ok_and(|(op, _)| job.supports(op))) {
            Some(json!({"id":self.id,"description":self.description,"args":"{}","op":"learned.recipe"}))
        } else { None }
    }
    pub fn call(&self, raw: &str) -> Result<Value, String> {
        if raw.len() > MAX_ARGS_BYTES { return Err("script params exceed byte limit".into()); }
        let params: Value = serde_json::from_str(raw).map_err(|_| "script params must be JSON")?;
        if !params.is_object() { return Err("script params must be an object".into()); }
        // The sandbox validates the full params_schema before any primitive dispatch.
        Ok(json!({"id":self.id,"target":self.target,"digest":self.digest,"params":params}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn script_metadata_and_json_params() {
        let mut v = json!({"kind":"script","id":"learned_patrol","description":"Patrol until stopped",
            "params_schema":{"type":"object"},"target":"js-sandbox-v1","digest":format!("sha256:{}", "a".repeat(64))});
        let r: Recipe = serde_json::from_value(v.clone()).unwrap();
        assert!(r.validate().is_ok());
        assert_eq!(r.call("{\"rounds\":100}").unwrap()["params"]["rounds"], 100);
        assert!(r.call("[]").is_err());
        v["target"] = json!("node");
        assert!(serde_json::from_value::<Recipe>(v).unwrap().validate().is_err());
    }
    #[test]
    fn legacy_recipe_remains_valid() {
        let r: Recipe = serde_json::from_value(json!({"id":"learned_halt","description":"Stop",
            "steps":[{"skill":"stop","args_json":"{}"}]})).unwrap();
        assert!(r.validate().is_ok());
    }
}
