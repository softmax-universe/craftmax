//! Zero-LLM feasibility over pinned vanilla facts. Hypothetical plans never
//! authorize harvests, imply visibility or replace an adapter failure status.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

#[derive(Debug, Deserialize)]
pub struct Knowledge {
    pub version: String,
    pub items: BTreeMap<String, Item>,
    pub blocks: BTreeMap<String, BlockFacts>,
    pub fuels: BTreeMap<String, u32>,
    pub drops: BTreeMap<String, String>,
}
#[derive(Debug, Deserialize)]
pub struct BlockFacts {
    pub support: bool,
    pub full: bool,
    pub gravity: bool,
}
#[derive(Debug, Deserialize)]
pub struct Item {
    pub recipes: Vec<Recipe>,
    pub mines: Vec<Mine>,
}
#[derive(Debug, Deserialize)]
pub struct Recipe {
    pub id: String,
    pub count: u32,
    pub station: Option<String>,
    pub slots: Vec<Slot>,
    #[serde(default)]
    pub smelt: bool,
}
#[derive(Debug, Deserialize)]
pub struct Slot {
    pub alts: Vec<String>,
    pub count: u32,
}
#[derive(Debug, Deserialize)]
pub struct Mine {
    pub block: String,
    pub tools: Vec<String>,
    pub count: u32,
}
pub fn vanilla() -> &'static Knowledge {
    static DATA: OnceLock<Knowledge> = OnceLock::new();
    DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../knowledge.json")).expect("checked vanilla facts")
    })
}
#[derive(Clone, Debug, Default)]
pub struct FeasibilityInput {
    pub inventory: BTreeMap<String, u32>,
    pub stash: BTreeMap<String, u32>,
    /// Only caller-observed/remembered sources; generation levels are not visibility.
    pub known: BTreeSet<String>,
}
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct Blocker {
    pub kind: String,
    pub item: String,
    pub text: String,
}
fn gap(kind: &str, item: &str, text: String) -> Blocker {
    Blocker {
        kind: kind.into(),
        item: item.into(),
        text,
    }
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Feasibility {
    pub item: String,
    pub count: u32,
    pub route_exists: bool,
    pub feasible: bool,
    pub blocker: Option<Blocker>,
    pub missing: BTreeMap<String, u32>,
    pub chain: Vec<Value>,
    pub explain_gap: String,
}
#[derive(Clone)]
struct Search {
    inv: BTreeMap<String, u32>,
    stash: BTreeMap<String, u32>,
    missing: BTreeMap<String, u32>,
    chain: Vec<Value>,
    requirements: Vec<Blocker>,
}
impl Search {
    fn held(&self, n: &str) -> u32 {
        *self.inv.get(n).unwrap_or(&0)
    }
    fn take(&mut self, n: &str, k: u32) {
        *self.inv.entry(n.into()).or_default() -= k;
    }
    fn add(&mut self, n: &str, k: u32) {
        *self.inv.entry(n.into()).or_default() += k;
    }
    fn cost(&self) -> (usize, usize) {
        (
            self.requirements
                .iter()
                .filter(|r| r.kind == "no_source")
                .count(),
            self.chain.len(),
        )
    }
}
impl Knowledge {
    pub fn plan_for(&self, item: &str, count: u32, input: &FeasibilityInput) -> Feasibility {
        let mut out = Feasibility {
            item: item.into(),
            count,
            ..Default::default()
        };
        if !(1..=4096).contains(&count) {
            out.blocker = Some(gap("invalid_count", item, "count must be 1..4096".into()));
        } else {
            let mut state = Search {
                inv: input.inventory.clone(),
                stash: input.stash.clone(),
                missing: BTreeMap::new(),
                chain: vec![],
                requirements: vec![],
            };
            let mut fuel = 4000;
            match self.ensure(item, count, input, &mut state, &[], &mut fuel) {
                Ok(()) => {
                    out.route_exists = true;
                    out.feasible = !state.requirements.iter().any(|r| r.kind == "no_source");
                    out.blocker = state.requirements.first().cloned();
                }
                Err(e) => {
                    out.blocker = Some(e);
                }
            }
            out.missing = state.missing;
            out.chain = state.chain;
        }
        out.explain_gap = if out.feasible {
            format!(
                "{} {item}: feasible from supplied stock and known sources (advisory)",
                count
            )
        } else {
            out.blocker
                .as_ref()
                .map(|b| b.text.clone())
                .unwrap_or_else(|| "no known route".into())
        };
        out
    }
    fn station(
        &self,
        n: &str,
        input: &FeasibilityInput,
        s: &mut Search,
        stack: &[String],
        budget: &mut usize,
    ) -> Result<(), Blocker> {
        if s.held(n) > 0 || input.known.contains(n) {
            Ok(())
        } else {
            self.ensure(n, 1, input, s, stack, budget)
        }
    }
    fn ensure(
        &self,
        n: &str,
        k: u32,
        input: &FeasibilityInput,
        s: &mut Search,
        stack: &[String],
        budget: &mut usize,
    ) -> Result<(), Blocker> {
        if *budget == 0 || s.chain.len() >= 128 {
            return Err(gap(
                "search_limit",
                n,
                "bounded feasibility search exhausted; route unknown".into(),
            ));
        }
        *budget -= 1;
        let data = self.items.get(n).ok_or_else(|| {
            gap(
                "unknown_item",
                n,
                format!("unknown item {n} in Minecraft {}", self.version),
            )
        })?;
        if s.held(n) >= k {
            return Ok(());
        }
        let stash = (*s.stash.get(n).unwrap_or(&0)).min(k - s.held(n));
        if stash > 0 {
            *s.stash.get_mut(n).unwrap() -= stash;
            s.add(n, stash);
            s.chain.push(json!({"op":"fetch","item":n,"count":stash}));
        }
        if s.held(n) >= k {
            return Ok(());
        }
        if stack.len() >= 16 || stack.iter().any(|v| v == n) {
            return Err(gap("cycle", n, format!("cyclic dependency for {n}")));
        }
        let mut stack = stack.to_vec();
        stack.push(n.into());
        let deficit = k - s.held(n);
        let mut best: Option<Search> = None;
        let mut failure = None;
        // Routes run against clones: failed alternatives must not spend shared stock.
        for mine in &data.mines {
            let mut c = s.clone();
            let result = (|| {
                if !mine.tools.is_empty() && !mine.tools.iter().any(|t| c.held(t) > 0) {
                    let mut choice: Option<Search> = None;
                    for tool in &mine.tools {
                        let mut candidate = c.clone();
                        if self
                            .ensure(tool, 1, input, &mut candidate, &stack, budget)
                            .is_ok()
                            && choice.as_ref().is_none_or(|b| candidate.cost() < b.cost())
                        {
                            choice = Some(candidate);
                        }
                        if choice.as_ref().is_some_and(|b| b.cost().0 == 0) {
                            break;
                        }
                    }
                    c=choice.ok_or_else(||gap("need_tool",n,format!("need a qualifying tool to harvest {}; held tools do not satisfy its harvest tier",mine.block)))?;
                }
                if !input.known.contains(&mine.block) {
                    c.requirements.push(gap(
                        "no_source",
                        n,
                        format!(
                            "no {} in sight or known for {n}; explore before mining",
                            mine.block
                        ),
                    ));
                }
                *c.missing.entry(n.into()).or_default() += deficit;
                c.add(n, deficit);
                c.chain.push(json!({"op":"mine","block":mine.block,"item":n,"count":deficit,"blocks":deficit.div_ceil(mine.count.max(1))}));
                Ok(())
            })();
            match result {
                Ok(()) if best.as_ref().is_none_or(|b| c.cost() < b.cost()) => best = Some(c),
                Err(e) => {
                    if failure.is_none() {
                        failure = Some(e);
                    }
                }
                _ => {}
            }
        }
        for recipe in &data.recipes {
            if recipe.count == 0 || recipe.slots.is_empty() {
                continue;
            }
            let mut c = s.clone();
            let reps = deficit.div_ceil(recipe.count);
            let result = (|| {
                if let Some(station) = &recipe.station {
                    self.station(station, input, &mut c, &stack, budget)?;
                }
                for slot in &recipe.slots {
                    let mut amount = slot
                        .count
                        .checked_mul(reps)
                        .filter(|n| *n <= 65536)
                        .ok_or_else(|| {
                            gap("search_limit", n, "quantity exceeds search bound".into())
                        })?;
                    // Across repeated crafts, different valid ingredients may fill
                    // this physical slot. Reserve supplied alternatives first.
                    for alt in &slot.alts {
                        let used = c.held(alt).min(amount);
                        c.take(alt, used);
                        amount -= used;
                    }
                    if amount == 0 {
                        continue;
                    }
                    let mut choice: Option<(Search, String)> = None;
                    let mut err = None;
                    // Try held alternatives first; preserve exact recipe slots (no
                    // cross-slot union that invents unsupported ingredient combos).
                    let mut alts = slot.alts.iter().collect::<Vec<_>>();
                    alts.sort_by_key(|a| std::cmp::Reverse(c.held(a)));
                    for alt in alts {
                        let mut candidate = c.clone();
                        match self.ensure(alt, amount, input, &mut candidate, &stack, budget) {
                            Ok(()) => {
                                candidate.take(alt, amount);
                                if choice
                                    .as_ref()
                                    .is_none_or(|(b, _)| candidate.cost() < b.cost())
                                {
                                    choice = Some((candidate, alt.clone()));
                                }
                            }
                            Err(e) => {
                                if err.is_none() {
                                    err = Some(e);
                                }
                            }
                        }
                        if choice.as_ref().is_some_and(|(b, _)| b.cost().0 == 0) {
                            break;
                        }
                    }
                    c = choice.map(|(c, _)| c).ok_or_else(|| {
                        err.unwrap_or_else(|| {
                            gap("no_recipe", n, "empty ingredient alternatives".into())
                        })
                    })?;
                }
                if recipe.smelt {
                    // Consume fuel after recipe ingredients have been reserved.
                    let mut left = reps
                        .checked_mul(200)
                        .ok_or_else(|| gap("search_limit", n, "fuel overflow".into()))?;
                    let mut fuels = self.fuels.iter().collect::<Vec<_>>();
                    fuels.sort_by_key(|(_, ticks)| std::cmp::Reverse(**ticks));
                    for (f, ticks) in &fuels {
                        let used = c.held(f).min(left.div_ceil(**ticks));
                        if used > 0 {
                            c.take(f, used);
                            left = left.saturating_sub(used * **ticks);
                        }
                    }
                    if left > 0 {
                        // A bounded route to coal; do not recurse into charcoal/fuel cycles.
                        let coal = "minecraft:coal";
                        let units = left.div_ceil(1600);
                        self.ensure(coal, units, input, &mut c, &stack, budget)
                            .map_err(|_| {
                                gap(
                                    "need_fuel",
                                    coal,
                                    format!("need fuel for {reps} smelts of {n}"),
                                )
                            })?;
                        c.take(coal, units);
                    }
                }
                let made = reps
                    .checked_mul(recipe.count)
                    .ok_or_else(|| gap("search_limit", n, "output overflow".into()))?;
                c.add(n, made);
                c.chain.push(json!({"op":if recipe.smelt{"smelt"}else{"craft"},"recipe":recipe.id,"item":n,"count":made}));
                Ok(())
            })();
            match result {
                Ok(()) if best.as_ref().is_none_or(|b| c.cost() < b.cost()) => best = Some(c),
                Err(e) => {
                    if failure.is_none() {
                        failure = Some(e);
                    }
                }
                _ => {}
            }
        }
        if let Some(best) = best {
            *s = best;
            Ok(())
        } else {
            Err(failure.unwrap_or_else(|| {
                gap(
                    "unobtainable",
                    n,
                    format!("no supported recipe, smelt or natural harvest route for {n}"),
                )
            }))
        }
    }
}

/// Project only supplied state; do not treat a source's typical generation level
/// as evidence of its presence. Snapshot freshness stays advisory after a failure.
pub fn observation_input(raw: Option<&str>) -> Option<FeasibilityInput> {
    let wire: Value = serde_json::from_str(raw?).ok()?;
    let data = &wire["params"]["data"];
    let inventory = data["inventory"].as_array()?;
    let mut out = FeasibilityInput::default();
    for row in inventory {
        let item = row["item"].as_str()?;
        let count = u32::try_from(row["count"].as_u64()?).ok()?;
        let n = out.inventory.entry(item.into()).or_default();
        *n = n.checked_add(count)?;
    }
    for key in ["near", "scan"] {
        for row in data[key].as_array().into_iter().flatten() {
            if let Some(n) = row["block"].as_str() {
                out.known.insert(n.into());
            }
        }
    }
    Some(out)
}

/// Add advisory metadata to the product's receipt envelope, not the signed/raw
/// adapter outcome. The failure code/status/evidence remain byte-for-byte facts.
/// Inventory and sources must be supplied by the trusted current observation.
pub fn annotate_failure(row: &mut Value, input: Option<&FeasibilityInput>) {
    if row["outcome"]["result"]["status"] == "done" {
        return;
    }
    if matches!(
        row["outcome"]["result"]["code"].as_str(),
        Some(
            "out_of_reach"
                | "too_far"
                | "occupied"
                | "not_in_claim"
                | "invalid_region"
                | "claim_limit"
                | "busy"
                | "cancelled"
                | "canceled"
                | "timed_out"
                | "timeout"
                | "blocked"
                | "interrupted"
                | "protected"
                | "unbreakable"
                | "target_changed"
        )
    ) {
        return;
    }
    let args: Value = row["args_json"]
        .as_str()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Value::Null);
    let Some(item) = args["block"].as_str().or_else(|| args["item"].as_str()) else {
        return;
    };
    let Some(input) = input else {
        row["knowledge"] = json!({"advisory":true,"blocker":{"kind":"observation_required","item":item},"missing":{},"explainGap":"Fresh inventory and known sources are required; no stock inferred from this failed receipt."});
        return;
    };
    let count = args["count"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .unwrap_or(1);
    let f = vanilla().plan_for(item, count, input);
    row["knowledge"] = json!({"advisory":true,"inventory_basis":"last supplied observation; requery before effects","version":vanilla().version,"blocker":f.blocker,"missing":f.missing,"explainGap":f.explain_gap,"routeExists":f.route_exists,"feasible":f.feasible,"chain":f.chain});
}

pub(crate) fn failure_row(
    id: &str,
    op: &str,
    args: &str,
    superseded: bool,
    outcome: &Value,
    observation: Option<&str>,
) -> Value {
    let mut row =
        json!({"action_id":id,"op":op,"args_json":args,"superseded":superseded,"outcome":outcome});
    annotate_failure(&mut row, observation_input(observation).as_ref());
    row
}
