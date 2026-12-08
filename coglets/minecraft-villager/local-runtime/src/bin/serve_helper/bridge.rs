//! Trusted private-IPC bridge, never an interpreter for guest proposals.
use super::{HelperGuest, LocalRouter};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};

#[derive(Default)]
pub struct PhysicalLinks {
    routes: BTreeMap<String, LocalRouter>,
    // Native request -> (body route, original guest correlation).
    pending: BTreeMap<String, (String, String)>,
    // Cancel delivery retires active custody, not the signed native ledger.
    // Retain exact tuples so a late receipt can only be discarded, never reused.
    retired: BTreeMap<String, Value>,
}
impl PhysicalLinks {
    #[cfg(test)]
    pub(super) fn hold_dispatch(&mut self, delay: std::time::Duration) {
        for route in self.routes.values_mut() {
            route.hold_dispatch(delay);
        }
    }
    pub async fn provision(
        directory: &Path,
        router: &LocalRouter,
        config: &mut Value,
    ) -> Result<Self> {
        let bodies = config["bodies"].as_array_mut().context("bodies")?;
        ensure!(!bodies.is_empty() && bodies.len() <= 3, "body count");
        let mut this = Self::default();
        for (index, body) in bodies.iter_mut().enumerate() {
            let id = body["body"].as_str().context("body id")?.to_owned();
            ensure!(
                id != "h_helper" && !this.routes.contains_key(&id),
                "duplicate/command body"
            );
            let target = body["target"].as_str().context("body target")?;
            let route = router
                .provision_child(&directory.join(format!("body-{index}")), &id, target)
                .await?;
            // The input roster is not proof of an enrolled actuator. Replace its
            // illustrative ID only with this newly signed native principal.
            body["actuator"] = json!(route.executor());
            this.routes.insert(id, route);
        }
        Ok(this)
    }
    pub fn current(&self) -> bool {
        self.routes
            .values()
            .all(|r| r.current() && !r.pending_expired())
    }
    pub fn fence(&self) {
        for route in self.routes.values() {
            route.fence();
        }
    }
    pub async fn close(&mut self) -> Result<()> {
        self.fence();
        let mut error = None;
        for route in self.routes.values_mut() {
            if let Err(e) = route.close().await {
                error = Some(e);
            }
        }
        if let Some(e) = error {
            return Err(e);
        }
        Ok(())
    }
    pub async fn release(
        &mut self,
        guest: &mut HelperGuest,
        router: &mut LocalRouter,
        config: &Value,
        result: Value,
    ) -> Result<Value> {
        let mut assigned = vec![];
        let mut cancelled = vec![];
        let mut completions = vec![];
        for action in result["actions"].as_array().context("guest actions")? {
            ensure!(router.current() && self.current(), "native authority lost");
            guest.health(router.logical_time())?;
            ensure!(
                action["coglet"] == config["executor"],
                "foreign guest effect"
            );
            let args = &action["args"];
            let correlation = action["correlation_id"]
                .as_str()
                .context("effect correlation")?;
            coglet_cli::checked("correlation-id", &json!(correlation))?;
            match action["capability"].as_str() {
                Some("intent.request") => {
                    ensure!(args["owner"] == config["executor"], "foreign child origin");
                    let body = args["body"].as_str().context("child body")?;
                    let route = self.routes.get_mut(body).context("unenrolled child body")?;
                    ensure!(
                        args["executor"] == route.executor(),
                        "foreign child executor"
                    );
                    let id = args["request"].as_str().context("child id")?.to_owned();
                    let emergency = args["kind"] == "minecraft.helper.act"
                        && args["payload"]["op"] == "mc.stop";
                    ensure!(
                        self.pending.len() < if emergency { 27 } else { 24 }
                            && !self.pending.contains_key(&id),
                        "child capacity/replay"
                    );
                    // ONLY this native admission/delivery/assignment result is
                    // executable. Never return action.args to the parent.
                    let native = route.assign_live(guest, args).await?;
                    self.pending.insert(id, (body.into(), correlation.into()));
                    assigned.push(native);
                }
                Some("intent.cancel") => {
                    let id = args["request"].as_str().context("cancel id")?;
                    let (body, corr) = self.pending.get(id).context("unknown cancelled child")?;
                    ensure!(corr == correlation, "cancel correlation mismatch");
                    ensure!(self.retired.len() < 4096, "cancel history capacity");
                    let delivered = self
                        .routes
                        .get_mut(body)
                        .unwrap()
                        .cancel_live(guest, args)
                        .await?;
                    self.retired.insert(id.to_owned(), delivered.clone());
                    self.pending.remove(id);
                    cancelled.push(delivered);
                }
                Some("intent.complete") => {
                    let report = router.complete_live(guest, args).await?;
                    completions.push(json!({"report":report,"correlation_id":correlation}));
                }
                _ => bail!("unsupported guest effect"),
            }
        }
        let mut out = json!({"assigned":assigned,"cancelled":cancelled,"completions":completions,"record_hash":result["record_hash"],"physical_actuation":!assigned.is_empty()});
        // Retain the old menu response fields for a single local completion.
        if completions.len() == 1 {
            out["report"] = completions[0]["report"].clone();
            out["correlation_id"] = completions[0]["correlation_id"].clone();
        }
        Ok(out)
    }
    pub async fn complete(
        &mut self,
        guest: &mut HelperGuest,
        router: &mut LocalRouter,
        config: &Value,
        report: Value,
    ) -> Result<Value> {
        let id = report["request"]
            .as_str()
            .context("receipt request")?
            .to_owned();
        if let Some(cancelled) = self.retired.get(&id) {
            ensure!(
                report["status"]
                    .as_str()
                    .is_some_and(|s| ["succeeded", "failed", "cancelled"].contains(&s)),
                "nonterminal retired receipt"
            );
            for field in [
                "request", "owner", "executor", "turn", "call", "epoch", "deadline",
            ] {
                ensure!(
                    report[field] == cancelled[field],
                    "retired report tuple mismatch"
                );
            }
            // No receipt disclosure or guest success after a cancellation fence.
            return Ok(
                json!({"assigned":[],"cancelled":[],"completions":[],"physical_actuation":false}),
            );
        }
        let (body, correlation) = self
            .pending
            .get(&id)
            .context("unassigned/replayed receipt")?
            .clone();
        // Tuple/schema/authority/custody checks, return peering and native
        // take_report all precede authenticated delivery into the real guest.
        let released = self
            .routes
            .get_mut(&body)
            .unwrap()
            .complete_live(guest, &report)
            .await?;
        self.pending.remove(&id);
        let result = guest.tick(
            router.logical_time(),
            "intent.report",
            &correlation,
            released,
        )?;
        self.release(guest, router, config, result).await
    }
}
impl Drop for PhysicalLinks {
    fn drop(&mut self) {
        self.fence();
    }
}
