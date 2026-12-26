//! Product-local operation classification and body support.
use crate::Job;
pub(crate) fn is_memory_lookup(op: &str) -> bool {
    op.starts_with("kb.") || matches!(op, "skill.search" | "skill.read")
}
pub(crate) fn is_readonly_lookup(op: &str) -> bool {
    op == "mc.query" || is_memory_lookup(op)
}

impl Job {
    pub(crate) fn supports(&self, op: &str) -> bool {
        // Memory lookups and skill execution are product-local contracts, not body capabilities.
        is_memory_lookup(op)
            || op == "skill.run"
            || op == "actor.assign_program"
            || op == "factory.request"
            || self.advertised_ops.as_ref().map_or_else(
                || !matches!(op, "mc.fill_area" | "mc.clear_area" | "mc.blueprint"),
                |ops| ops.iter().any(|advertised| advertised == op),
            )
    }
}
