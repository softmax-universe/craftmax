//! Process-local, bounded creative pre-images. Receipts prove writes, never prior air.
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
pub const CAP: usize = 4096;
type Pos = (i64, i64, i64);
fn pos(v: &Value) -> Option<Pos> {
    Some((v["x"].as_i64()?, v["y"].as_i64()?, v["z"].as_i64()?))
}
fn point(p: Pos) -> Value {
    json!({"x":p.0,"y":p.1,"z":p.2})
}
#[derive(Clone)]
pub struct Capture {
    pub scope: Value,
    pub key: Value,
    before: BTreeMap<Pos, String>,
}
struct Cell {
    scope: Value,
    key: Value,
    pos: Pos,
    prior: Option<String>,
    written: String,
    attempted: bool,
    terminal: bool,
    conflict: bool,
}
#[derive(Default)]
pub struct Ledger {
    cells: Vec<Cell>,
    // Latest write at each scoped coordinate; rebuilt only after task eviction.
    index: BTreeMap<(String, Pos), usize>,
    // Oversized tasks must not advertise a partial task baseline as undoable.
    truncated: BTreeSet<String>,
}
pub fn creative(t: &crate::telemetry::Telemetry, body: &Value) -> bool {
    t.connected
        && t.bodies.as_array().is_some_and(|bs| {
            bs.iter()
                .any(|b| b["body"] == *body && b["data"]["capabilities"]["creative"] == true)
        })
}
pub fn scope(t: &crate::telemetry::Telemetry, body: &Value) -> Value {
    json!({"session":t.session,"body":body,"owner":t.state["data"]["owner"]["player"]})
}
pub fn fence(t: &crate::telemetry::Telemetry) -> Value {
    json!({"scope":scope(t,&t.selected),"selection_epoch":t.selection_epoch,
        "owner":{ "player":t.state["data"]["owner"]["player"],"stop_epoch":t.state["data"]["owner"]["stop_epoch"],"presence_epoch":t.state["data"]["owner"]["presence_epoch"],"delegation_epoch":t.state["data"]["owner"]["delegation_epoch"]}})
}
pub fn eligible(t: &crate::telemetry::Telemetry) -> bool {
    creative(t, &t.selected)
        && t.session.is_string()
        && t.state["data"]["owner"]["player"].is_string()
        && t.state["data"]["owner"]["stop_epoch"].is_string()
        && t.state["data"]["owner"]["online"] == true
        && t.state["body"] == t.selected
}
pub fn fenced(t: &crate::telemetry::Telemetry, expected: &Value) -> bool {
    eligible(t) && fence(t) == *expected
}
impl Capture {
    pub fn new(scope: Value, key: Value, scan: &Value) -> Self {
        let before = scan
            .as_array()
            .into_iter()
            .flatten()
            .take(CAP)
            .filter_map(|r| Some((pos(&r["pos"])?, r["block"].as_str()?.to_owned())))
            .collect();
        Self { scope, key, before }
    }
}
fn task_id(scope: &Value, key: &Value) -> String {
    json!([scope, key["job"], key["task"]]).to_string()
}
impl Ledger {
    fn evict_oldest_task(&mut self) -> String {
        let oldest = task_id(&self.cells[0].scope, &self.cells[0].key);
        let mut removed = BTreeSet::new();
        // Preserve conflicts caused by evicted writes that followed retained
        // writes. Eviction is never permission to undo another task's work.
        for cell in self.cells.iter_mut().rev() {
            let coordinate = (cell.scope.to_string(), cell.pos);
            if task_id(&cell.scope, &cell.key) == oldest {
                removed.insert(coordinate);
            } else if removed.contains(&coordinate) {
                cell.conflict = true;
            }
        }
        self.cells.retain(|c| task_id(&c.scope, &c.key) != oldest);
        self.truncated.remove(&oldest);
        self.index.clear();
        for (i, c) in self.cells.iter().enumerate() {
            self.index.insert((c.scope.to_string(), c.pos), i);
        }
        oldest
    }
    pub fn record(&mut self, capture: Capture, receipt: &Value) {
        let inner = receipt
            .pointer("/result/result")
            .or_else(|| receipt.get("result"))
            .unwrap_or(receipt);
        for row in inner["evidence"]["changed"]
            .as_array()
            .into_iter()
            .flatten()
        {
            let (Some(p), Some(block)) = (pos(&row["pos"]), row["to"].as_str()) else {
                continue;
            };
            // Merge consecutive writes to this coordinate only. A different
            // part writing in between must remain visible to conflict checks.
            let coordinate = (capture.scope.to_string(), p);
            if let Some(cell) = self
                .index
                .get(&coordinate)
                .and_then(|&i| self.cells.get_mut(i))
                .filter(|c| c.key == capture.key && !c.attempted)
            {
                cell.written = block.into();
                continue;
            }
            if self.cells.len() == CAP {
                let evicted = self.evict_oldest_task();
                if evicted == task_id(&capture.scope, &capture.key) {
                    self.truncated.insert(evicted);
                }
            }
            self.index.insert(coordinate, self.cells.len());
            self.cells.push(Cell {
                scope: capture.scope.clone(),
                key: capture.key.clone(),
                pos: p,
                // A stale scan cannot override the adapter's actual pre-write state.
                prior: capture
                    .before
                    .get(&p)
                    .filter(|b| row["from"] == b.as_str())
                    .cloned(),
                written: block.into(),
                attempted: false,
                terminal: false,
                conflict: false,
            });
        }
    }
    pub fn set_terminal(&mut self, task: &Value, terminal: bool) {
        for cell in &mut self.cells {
            if cell.key["task"] == *task {
                cell.terminal = terminal;
            }
        }
    }
    pub fn available(&self, scope: &Value, job: &str, task: &str, part: Option<&str>) -> bool {
        let terminal = self.cells.iter().any(|c| {
            c.scope == *scope && c.key["job"] == job && c.key["task"] == task && c.terminal
        });
        (part.is_some() || terminal)
            && self
                .plan(scope, job, task, part)
                .iter()
                .any(Self::restorable)
    }
    /// Latest task in `scope` with at least one restorable cell, terminal or not.
    pub fn latest_restorable(&self, scope: &Value) -> Option<(String, String)> {
        self.cells
            .iter()
            .rev()
            .filter(|c| c.scope == *scope)
            .find_map(|c| {
                let (job, task) = (c.key["job"].as_str()?, c.key["task"].as_str()?);
                self.plan(scope, job, task, None)
                    .iter()
                    .any(Self::restorable)
                    .then(|| (job.to_string(), task.to_string()))
            })
    }
    fn restorable(row: &Value) -> bool {
        row["conflict"] != true && row["attempted"] != true && row["prior_block"] != "unknown"
    }
    pub fn summary(&self, scope: &Value) -> Value {
        let mut groups = BTreeMap::new();
        let mut tasks = BTreeMap::new();
        for c in self.cells.iter().filter(|c| c.scope == *scope) {
            let (Some(job), Some(task), Some(part)) = (
                c.key["job"].as_str(),
                c.key["task"].as_str(),
                c.key["part"].as_str(),
            ) else {
                continue;
            };
            groups.entry(c.key.to_string()).or_insert_with(|| {
                let rows = self.plan(scope, job, task, Some(part));
                let task_restorable = tasks.entry((job, task)).or_insert_with(|| {
                    self.plan(scope, job, task, None)
                        .iter()
                        .filter(|r| Self::restorable(r))
                        .count()
                });
                json!({
                    "key":c.key, "terminal":c.terminal, "cells":rows.len(),
                    "restorable":rows.iter().filter(|r| Self::restorable(r)).count(),
                    "task_restorable":*task_restorable,
                    "unknown":rows.iter().filter(|r| r["prior_block"] == "unknown").count(),
                    "attempted":rows.iter().filter(|r| r["attempted"] == true).count()
                })
            });
        }
        json!({"scope":"daemon_process","body":scope["body"],"limit":CAP,"cells":self.cells.len(),"overflow":!self.truncated.is_empty(),"parts":groups.into_values().collect::<Vec<_>>()})
    }
    // The earliest selected pre-image and latest selected write win per cell.
    // A later unselected write is a conflict, never permission to undo another task.
    pub fn plan(&self, scope: &Value, job: &str, task: &str, part: Option<&str>) -> Vec<Value> {
        let selected = |c: &Cell| {
            c.key["job"] == job && c.key["task"] == task && part.is_none_or(|p| c.key["part"] == p)
        };
        let mut cells = BTreeMap::<Pos, Value>::new();
        for c in self.cells.iter().filter(|c| c.scope == *scope) {
            if !selected(c) {
                if let Some(row) = cells.get_mut(&c.pos) {
                    row["conflict"] = json!(true);
                }
                continue;
            }
            let row = cells
                .entry(c.pos)
                .or_insert_with(|| json!({"conflict":false,"pos":point(c.pos),"prior_block":c.prior.clone().unwrap_or_else(||"unknown".into())}));
            if self.truncated.contains(&task_id(&c.scope, &c.key)) {
                row["prior_block"] = json!("unknown");
            }
            row["conflict"] = json!(row["conflict"] == true || c.conflict);
            row["expected_block"] = json!(c.written);
            row["attempted"] = json!(row["attempted"] == true || c.attempted);
        }
        cells.into_values().collect()
    }
    // Consume before the send. Uncertain sends must not be automatically retried.
    pub fn attempt(&mut self, scope: &Value, row: &Value) {
        for c in self
            .cells
            .iter_mut()
            .filter(|c| c.scope == *scope && Some(c.pos) == pos(&row["pos"]))
        {
            c.attempted = true;
        }
    }
}
#[cfg(test)]
#[path = "creative_undo_eviction_tests.rs"]
mod eviction_tests;

#[cfg(test)]
mod tests {
    use super::*;
    fn key(part: &str) -> Value {
        json!({"job":"j","task":"t","part":part})
    }
    fn receipt(x: i64, block: &str) -> Value {
        json!({"result":{"result":{"status":"done","evidence":{"changed":[{"pos":{"x":x,"y":0,"z":0},"from":"minecraft:air","to":block}]}}}})
    }
    #[test]
    fn observed_only_and_receipt_only() {
        let mut l = Ledger::default();
        let cap = Capture::new(
            json!("s"),
            key("p"),
            &json!([{"pos":{"x":1,"y":0,"z":0},"block":"minecraft:stone"}]),
        );
        let mut dug = receipt(1, "minecraft:air");
        dug["result"]["result"]["evidence"]["changed"][0]["from"] = json!("minecraft:stone");
        l.record(cap.clone(), &dug);
        l.record(cap, &receipt(2, "minecraft:dirt"));
        let rows = l.plan(&json!("s"), "j", "t", None);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["prior_block"], "minecraft:stone");
        assert_eq!(rows[1]["prior_block"], "unknown");
        assert!(l.plan(&json!("other"), "j", "t", None).is_empty());
    }
    #[test]
    fn intervening_part_blocks_revert_but_not_whole_task() {
        let mut ledger = Ledger::default();
        let scope = json!("s");
        for (part, from, to) in [
            ("A", "minecraft:air", "minecraft:stone"),
            ("B", "minecraft:stone", "minecraft:dirt"),
            ("A", "minecraft:dirt", "minecraft:glass"),
        ] {
            let scan = json!([{"pos":point((0,0,0)), "block":from}]);
            let mut change = receipt(0, to);
            change["result"]["result"]["evidence"]["changed"][0]["from"] = json!(from);
            ledger.record(Capture::new(scope.clone(), key(part), &scan), &change);
            if part == "B" {
                // Earlier A writes do not block restoring B's own baseline.
                let b = ledger.plan(&scope, "j", "t", Some("B"));
                assert_eq!(b[0]["prior_block"], "minecraft:stone");
                assert!(Ledger::restorable(&b[0]));
            }
        }
        let rows = ledger.plan(&scope, "j", "t", Some("A"));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["conflict"], true);
        assert!(!ledger.available(&scope, "j", "t", Some("A")));
        let preview = ledger.summary(&scope);
        assert_eq!(preview["parts"][0]["cells"], 1);
        assert_eq!(preview["parts"][0]["restorable"], 0);
        assert_eq!(preview["parts"][0]["task_restorable"], 1);
        let all = ledger.plan(&scope, "j", "t", None);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0]["conflict"], false);
        assert_eq!(all[0]["prior_block"], "minecraft:air");
        assert_eq!(all[0]["expected_block"], "minecraft:glass");
        assert!(!ledger.available(&scope, "j", "t", Some("B")));
    }
    #[test]
    fn latest_restorable_includes_nonterminal_and_never_crosses_scope() {
        let mut ledger = Ledger::default();
        let scope = json!("scope-a");
        let scan = json!([{"pos":point((0,0,0)),"block":"minecraft:air"}]);
        ledger.record(
            Capture::new(scope.clone(), key("p"), &scan),
            &receipt(0, "minecraft:stone"),
        );
        assert!(!ledger.available(&scope, "j", "t", None));
        assert_eq!(
            ledger.latest_restorable(&scope),
            Some(("j".into(), "t".into()))
        );
        assert_eq!(ledger.latest_restorable(&json!("scope-b")), None);
        let row = ledger.plan(&scope, "j", "t", None).remove(0);
        ledger.attempt(&scope, &row);
        assert_eq!(ledger.latest_restorable(&scope), None);
    }
    #[test]
    fn cap_overlap_and_consumption() {
        let mut l = Ledger::default();
        for x in 0..4100 {
            l.record(
                Capture::new(json!("s"), key("p"), &json!([])),
                &receipt(x, "minecraft:dirt"),
            );
        }
        assert_eq!(l.cells.len(), 4);
        assert_eq!(l.summary(&json!("s"))["overflow"], true);
        assert!(!l.available(&json!("s"), "j", "t", Some("p")));
        l.record(
            Capture::new(json!("s"), key("p"), &json!([])),
            &receipt(0, "minecraft:stone"),
        );
        assert_eq!(l.cells.len(), 5);
        assert_eq!(l.index.len(), 5);
        let mut l = Ledger::default();
        for p in ["p", "q"] {
            l.record(
                Capture::new(json!("s"), key(p), &json!([])),
                &receipt(0, "minecraft:dirt"),
            );
        }
        let p = l.plan(&json!("s"), "j", "t", Some("p"));
        assert_eq!(p[0]["conflict"], true);
        assert_eq!(l.summary(&json!("s"))["parts"][0]["restorable"], 0);
        let all = l.plan(&json!("s"), "j", "t", None);
        assert_eq!(all.len(), 1);
        l.attempt(&json!("s"), &all[0]);
        assert_eq!(l.plan(&json!("s"), "j", "t", None)[0]["attempted"], true);
    }
}
