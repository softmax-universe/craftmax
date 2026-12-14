//! Factory data patches are bounded recipes of installed primitives, never executable code.
use super::*;
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    pub id: String,
    pub description: String,
    pub steps: Vec<Step>,
}
impl Recipe {
    pub fn validate(&self) -> Result<(), HostError> {
        if !self.id.starts_with("learned_")
            || self.id.len() > 64
            || !self.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
            || !bounded(&self.description, 512)
            || self.steps.is_empty()
            || self.steps.len() > MAX_BATCH
        {
            return Err(bad());
        }
        for step in &self.steps {
            let (op, _) = skill(step)?;
            if matches!(op, "factory.request" | "mc.run_skill") {
                return Err(bad());
            }
        }
        Ok(())
    }
}
