//! Host-side habit loop: fulfilled episodes -> `crystallize_habit` ->
//! `HabitCatalog::decide` -> `HabitRun::advance`.
//!
//! Habits are inert data. A decision only returns predicted actions to the
//! caller, which must still dispatch them through the normal gated Fabric action
//! path; nothing here reaches a body. State is an inspection projection and is
//! never execution authority, so it is intentionally in-memory.
use crate::Result;
use coglet_factory::capability::{
    FulfilledCluster, FulfilledEpisode, HabitDecision, HabitRequest, HabitRun, SkillHabit,
    StatePredicate, crystallize_habit,
};
use coglet_factory::catalog::HabitCatalog;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const MAX_CLUSTERS: usize = 8;
const MAX_EPISODES: usize = 16;
const MAX_RUNS: usize = 32;
const OWNER: &str = "craftmax-companion";
const CATALOG: &str = "craftmax.habits";
/// Read-mostly and build primitives a habit may replay. `mc.stop` is a safety
/// control and is never habit-replayed.
const PRIMITIVES: &[&str] = &[
    "mc.query",
    "mc.state",
    "mc.place",
    "mc.dig",
    "mc.fill_area",
    "mc.clear_area",
    "mc.blueprint",
];

struct Cluster {
    request_kind: String,
    state_predicates: Vec<StatePredicate>,
    episodes: Vec<FulfilledEpisode>,
}

pub(crate) struct Habits {
    clusters: BTreeMap<String, Cluster>,
    catalog: HabitCatalog<SkillHabit>,
    runs: BTreeMap<String, (HabitRun, u64)>,
    sequence: u64,
    habit_hit: u64,
    steps_executed: u64,
    llm_calls_avoided: u64,
    slow_planner_calls: u64,
}

impl Default for Habits {
    fn default() -> Self {
        Self {
            clusters: BTreeMap::new(),
            catalog: HabitCatalog { habits: vec![] },
            runs: BTreeMap::new(),
            sequence: 0,
            habit_hit: 0,
            steps_executed: 0,
            llm_calls_avoided: 0,
            slow_planner_calls: 0,
        }
    }
}

impl Habits {
    /// Counters for `/api/overview` and `/api/trace`.
    pub fn summary(&self) -> Value {
        json!({
            "habit_hit": self.habit_hit,
            "steps_executed": self.steps_executed,
            "llm_calls_avoided": self.llm_calls_avoided,
            "slow_planner_calls": self.slow_planner_calls,
            "crystallized": self.catalog.habits.iter()
                .map(|h| json!({"skill_id":h.skill_id,"skill_name":h.skill_name,"request_kind":h.request_kind}))
                .collect::<Vec<_>>(),
            "pending_clusters": self.clusters.iter()
                .map(|(name, c)| json!({"skill_name":name,"episodes":c.episodes.len()}))
                .collect::<Vec<_>>(),
            "active_runs": self.runs.len(),
        })
    }

    /// Collect one fulfilled episode. Once a cluster has at least three distinct
    /// episodes, attempt crystallization; an ambiguous cluster stays collectable.
    pub fn record(
        &mut self,
        skill_name: &str,
        state_predicates: Vec<StatePredicate>,
        episode: FulfilledEpisode,
    ) -> Result<Value> {
        if !self.clusters.contains_key(skill_name) && self.clusters.len() >= MAX_CLUSTERS {
            return Err("too many habit clusters".into());
        }
        let cluster = self
            .clusters
            .entry(skill_name.to_owned())
            .or_insert_with(|| Cluster {
                request_kind: episode.request.kind.clone(),
                state_predicates: state_predicates.clone(),
                episodes: vec![],
            });
        if cluster.request_kind != episode.request.kind
            || cluster.state_predicates != state_predicates
        {
            return Err("episode does not match the cluster request kind or predicates".into());
        }
        if cluster.episodes.iter().any(|e| e.id == episode.id) {
            return Err("duplicate episode id".into());
        }
        if cluster.episodes.len() >= MAX_EPISODES {
            return Err("habit cluster is full".into());
        }
        cluster.episodes.push(episode);
        let episodes = cluster.episodes.len();
        if episodes < 3 {
            return Ok(json!({"episodes":episodes,"crystallized":false}));
        }
        let fulfilled = FulfilledCluster {
            request_kind: cluster.request_kind.clone(),
            state_predicates: cluster.state_predicates.clone(),
            episodes: cluster.episodes.clone(),
        };
        let allowed: BTreeSet<String> = PRIMITIVES.iter().map(|p| (*p).to_owned()).collect();
        match crystallize_habit(OWNER, skill_name, CATALOG, &fulfilled, &allowed) {
            Ok(habit) => {
                let skill_id = habit.skill_id.clone();
                self.catalog.habits.retain(|h| h.skill_id != skill_id);
                self.catalog.habits.push(habit);
                Ok(json!({"episodes":episodes,"crystallized":true,"skill_id":skill_id}))
            }
            Err(_) => Ok(json!({"episodes":episodes,"crystallized":false,
                "reason":"cluster did not anti-unify; keep collecting distinct episodes"})),
        }
    }

    /// Pick a habit for `request`, or abstain to the slow planner (an LLM call).
    pub fn decide(
        &mut self,
        request: &HabitRequest,
        state: &Value,
        set_aside: &[String],
    ) -> Result<Value> {
        let decided = self.catalog.decide(request, state, set_aside, || ());
        let Ok(mut run) = decided else {
            self.slow_planner_calls += 1;
            return Ok(json!({"decision":"slow_planner","habit_hit":false,
                "llm_calls_avoided":0,"steps_executed":0}));
        };
        if self.runs.len() >= MAX_RUNS {
            self.slow_planner_calls += 1;
            return Err("too many active habit runs".into());
        }
        self.sequence += 1;
        let run_id = format!("run-{}", self.sequence);
        let out = self.step(&run_id, &mut run, state, set_aside);
        if matches!(out["decision"].as_str(), Some("act")) {
            self.runs.insert(run_id, (run, self.sequence));
        }
        Ok(out)
    }

    /// Feed a fresh observation after the previous action executed.
    pub fn observe(
        &mut self,
        run_id: &str,
        observed: &Value,
        set_aside: &[String],
    ) -> Result<Value> {
        let (mut run, tick) = self.runs.remove(run_id).ok_or("unknown habit run")?;
        let tick = tick + 1;
        let out = self.step(run_id, &mut run, observed, set_aside);
        if matches!(out["decision"].as_str(), Some("act")) {
            self.runs.insert(run_id.to_owned(), (run, tick));
        }
        Ok(out)
    }

    /// One cursor transition. An emitted action is one executed step and one
    /// avoided per-action slow-planner call; `habit_hit` is true only on the
    /// first action, matching `HabitRun::advance_with_telemetry`.
    fn step(
        &mut self,
        run_id: &str,
        run: &mut HabitRun,
        observed: &Value,
        set_aside: &[String],
    ) -> Value {
        let first = run_is_first(run);
        match run.advance(observed, set_aside, self.sequence) {
            HabitDecision::Act(action) => {
                self.steps_executed += 1;
                self.llm_calls_avoided += 1;
                if first {
                    self.habit_hit += 1;
                }
                json!({"decision":"act","run_id":run_id,"habit_hit":first,
                    "steps_executed":1,"llm_calls_avoided":1,
                    "action":{"primitive":action.kind,"args":action.args,"rule":action.rule}})
            }
            HabitDecision::Fulfilled => json!({"decision":"fulfilled","run_id":run_id,
                "habit_hit":false,"steps_executed":0,"llm_calls_avoided":0}),
            HabitDecision::SlowPlanner { surprise } => {
                self.slow_planner_calls += 1;
                json!({"decision":"slow_planner","run_id":run_id,"habit_hit":false,
                    "steps_executed":0,"llm_calls_avoided":0,
                    "surprise":surprise.is_some()})
            }
        }
    }
}

/// `HabitRun` keeps its cursor private; a serialized fresh run has `next == 0`.
fn run_is_first(run: &HabitRun) -> bool {
    serde_json::to_value(run).is_ok_and(|v| v["next"] == 0)
}
