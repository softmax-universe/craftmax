//! Read-only Pip Intentions ledger, S8 diagnostic sanitizer, and WAL metadata statting.
use super::Telemetry;
use serde_json::{Value, json};
use std::{collections::VecDeque, path::Path, sync::atomic::Ordering};

pub(super) const STEER_ADDITIVE: &str = "\nAlso do this (keep all earlier unfinished work): ";
pub(super) const STEER_REPLACE: &str =
    "\nOwner adjustment (supersedes conflicting earlier instructions): ";

#[derive(Clone, Default)]
pub(crate) struct WalFileMeta {
    pub present: bool,
    pub bytes: u64,
}

#[derive(Clone, Default)]
pub(crate) struct WalMeta {
    pub factory: WalFileMeta,
    pub product: WalFileMeta,
    pub fast: WalFileMeta,
    pub slow: WalFileMeta,
    pub face: WalFileMeta,
    pub memory: WalFileMeta,
    pub coworld: WalFileMeta,
}

#[derive(Clone, Default)]
pub(crate) struct GuestStats {
    pub commits: u64,
    pub last_record_hash: Option<String>,
    pub last_usage: Value,
    pub usage_history: VecDeque<Value>,
}

#[derive(Clone)]
pub(crate) struct IntentionEntry {
    pub correlation_id: String,
    pub status: String,
    pub goal: String,
    pub raw_request: String,
    pub intention: String,
    pub why: String,
    pub transitions: Vec<Value>,
    pub done: u64,
    pub total: u64,
    pub unit: String,
    pub phase: String,
    pub rounds: u64,
    pub receipts_count: usize,
    pub blocks_verified: Option<u64>,
    pub blocks_total: Option<u64>,
    pub doing_now: String,
    pub next_steps: Vec<String>,
    pub queue_total: usize,
    pub finishing_summary: Option<String>,
    pub trouble_level: String,
    pub trouble_count: u64,
    pub trouble_summary: String,
    pub trouble_details: Vec<String>,
    pub outcome: String,
    pub has_voxels: bool,
}

impl IntentionEntry {
    fn new(correlation_id: String, raw_request: String, goal: String, why: String) -> Self {
        let raw_request = sanitize_s8(&raw_request);
        let goal = sanitize_s8(&goal);
        let why = sanitize_s8(&why);
        let initial =
            json!({"kind":"adopted","label":why,"detail":clip(&raw_request, 180),"round":0});
        Self {
            correlation_id,
            status: "planning".into(),
            intention: goal.clone(),
            goal,
            raw_request,
            why,
            transitions: vec![initial],
            done: 0,
            total: 1,
            unit: "steps".into(),
            phase: "planning".into(),
            rounds: 0,
            receipts_count: 0,
            blocks_verified: None,
            blocks_total: None,
            doing_now: "Planning initial steps".into(),
            next_steps: Vec::new(),
            queue_total: 0,
            finishing_summary: None,
            trouble_level: "none".into(),
            trouble_count: 0,
            trouble_summary: String::new(),
            trouble_details: Vec::new(),
            outcome: String::new(),
            has_voxels: false,
        }
    }

    fn push_transition(&mut self, kind: &str, label: &str, detail: &str, round: u64) {
        let label = sanitize_s8(label);
        let detail = sanitize_s8(&clip(detail, 200));
        if self.transitions.last().is_some_and(|last| {
            last["kind"].as_str() == Some(kind)
                && last["label"].as_str() == Some(label.as_str())
                && last["detail"].as_str() == Some(detail.as_str())
        }) {
            return;
        }
        if self.transitions.len() >= 12 {
            self.transitions.remove(1);
        }
        self.transitions
            .push(json!({"kind":kind,"label":label,"detail":detail,"round":round}));
    }

    pub fn to_json(&self) -> Value {
        json!({
            "correlation_id": self.correlation_id,
            "status": self.status,
            "goal": self.goal,
            "raw_request": self.raw_request,
            "intention": self.intention,
            "why": self.why,
            "transitions": self.transitions,
            "progress": {
                "done": self.done, "total": self.total, "unit": self.unit, "phase": self.phase,
                "rounds": self.rounds, "receipts_count": self.receipts_count,
                "blocks_verified": self.blocks_verified, "blocks_total": self.blocks_total,
            },
            "doing_now": self.doing_now,
            "next_steps": self.next_steps,
            "queue_total": self.queue_total,
            "finishing_summary": self.finishing_summary,
            "trouble": {
                "level": self.trouble_level, "count": self.trouble_count,
                "summary": self.trouble_summary, "details": self.trouble_details,
            },
            "outcome": self.outcome,
            "has_voxels": self.has_voxels,
        })
    }
}

pub(crate) struct PrevSnapshot {
    pub active_corr: Option<String>,
    pub goal: Option<String>,
    pub val_err_len: usize,
    pub model_errors: u64,
}

impl PrevSnapshot {
    pub fn capture(product: &Value) -> Self {
        Self {
            active_corr: product["active"]["correlation"].as_str().map(str::to_owned),
            goal: product["goal"].as_str().map(str::to_owned),
            val_err_len: product["active"]["validation_errors"]
                .as_array()
                .map_or(0, Vec::len),
            model_errors: product["active"]["model_errors"].as_u64().unwrap_or(0),
        }
    }
}

pub(super) fn clip(text: &str, max_chars: usize) -> String {
    let mut out = String::new();
    for (i, ch) in text.chars().enumerate() {
        if i >= max_chars {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    out
}

pub(crate) fn sanitize_s8(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let rest = &input[i..];
        let lower_match = |needle: &str| {
            rest.len() >= needle.len()
                && rest.is_char_boundary(needle.len())
                && rest[..needle.len()].eq_ignore_ascii_case(needle)
        };
        let prev_word = i > 0 && (bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_');
        let after_word = |len: usize| {
            i + len < bytes.len()
                && (bytes[i + len].is_ascii_alphanumeric() || bytes[i + len] == b'_')
        };
        if !prev_word && lower_match("unknown") && !after_word(7) {
            out.push_str("unverified");
            i += 7;
            continue;
        }
        if !prev_word && lower_match("not observed") && !after_word(12) {
            out.push_str("unobserved");
            i += 12;
            continue;
        }
        if !prev_word && lower_match("available: false") {
            out.push_str("unavailable");
            i += 16;
            continue;
        }
        if !prev_word && lower_match("available:false") {
            out.push_str("unavailable");
            i += 15;
            continue;
        }
        let ch = rest.chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub(super) fn clean_goal_text(raw: &str) -> String {
    let base = raw
        .split(STEER_REPLACE)
        .last()
        .unwrap_or(raw)
        .replace(STEER_ADDITIVE, " + ");
    sanitize_s8(&clip(base.trim(), 220))
}

fn stat_file(path: &Path) -> WalFileMeta {
    match std::fs::metadata(path) {
        Ok(m) if m.is_file() => WalFileMeta {
            present: true,
            bytes: m.len(),
        },
        _ => WalFileMeta::default(),
    }
}

fn stat_receiver(root: &Path, name: &str) -> WalFileMeta {
    let wal_dir = root
        .join("guests")
        .join(format!("{name}-receiver"))
        .join("wal");
    if let Ok(entries) = std::fs::read_dir(&wal_dir) {
        let mut names: Vec<_> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
        names.sort();
        for dir in names {
            let meta = stat_file(&dir.join("state.wal"));
            if meta.present {
                return meta;
            }
        }
    }
    stat_file(
        &root
            .join("guests")
            .join(format!("{name}-receiver"))
            .join("authority.sqlite"),
    )
}

pub(crate) fn read_wal_meta(root: &Path) -> WalMeta {
    WalMeta {
        factory: stat_file(&root.join("runtime.wal")),
        product: stat_file(&root.join("guests/product.wal")),
        fast: stat_file(&root.join("guests/fast.wal")),
        slow: stat_file(&root.join("guests/slow.wal")),
        face: stat_receiver(root, "face"),
        memory: stat_receiver(root, "memory"),
        coworld: stat_receiver(root, "coworld"),
    }
}

pub(super) fn strip_mc(name: &str) -> &str {
    name.strip_prefix("minecraft:").unwrap_or(name)
}

pub(crate) fn humanize_op(op: &str, args: &Value) -> String {
    let coord = |v: &Value| -> Option<String> {
        Some(format!(
            "({}, {}, {})",
            v["x"].as_i64()?,
            v["y"].as_i64()?,
            v["z"].as_i64()?
        ))
    };
    match op {
        "mc.goto" | "goto" => {
            coord(args).map_or_else(|| "Move to target".into(), |c| format!("Fly to {c}"))
        }
        "mc.follow" | "follow" | "follow_owner" => "Follow you".into(),
        "mc.stop" | "stop" => "Stop movement".into(),
        "mc.place" | "place" => {
            let b = args["block"].as_str().map(strip_mc).unwrap_or("block");
            coord(args).map_or_else(|| format!("Place {b}"), |c| format!("Place {b} at {c}"))
        }
        "mc.dig" | "dig" => {
            coord(args).map_or_else(|| "Clear block".into(), |c| format!("Clear block at {c}"))
        }
        "mc.fill_area" | "fill_area" => {
            format!(
                "Fill area with {}",
                args["block"].as_str().map(strip_mc).unwrap_or("blocks")
            )
        }
        "mc.clear_area" | "clear_area" => "Clear build area".into(),
        "level_area" => "Level site terrain".into(),
        "mc.blueprint" | "blueprint" => "Construct blueprint batch".into(),
        "mc.query" | "query" => "Inspect nearby blocks".into(),
        "mc.collect" | "collect" => "Collect nearby items".into(),
        "mc.spawn_entity" | "spawn_entity" => format!(
            "Spawn {}",
            args["entity"]
                .as_str()
                .or_else(|| args["type"].as_str())
                .map(strip_mc)
                .unwrap_or("creature")
        ),
        "actor.assign_program" => match args["program"].as_str().unwrap_or("program") {
            "follow_owner" => "Follow you continuously".into(),
            "build_plan" => {
                let n = args["params"]["steps"].as_array().map_or(0, Vec::len);
                if n > 0 {
                    format!("Execute {n}-step build plan")
                } else {
                    "Execute build plan".into()
                }
            }
            "clear_area" => "Clear target volume".into(),
            "level_area" => "Level target site".into(),
            other => format!("Run {other}"),
        },
        "blueprint_plan" => "Verify 3D blueprint against world".into(),
        "expand_build_brief" => "Design architectural plan".into(),
        other => sanitize_s8(other),
    }
}

pub(super) fn parse_args(raw: &Value) -> Value {
    if let Some(s) = raw.as_str() {
        serde_json::from_str(s).unwrap_or(Value::Null)
    } else if raw.is_object() {
        raw.clone()
    } else {
        Value::Null
    }
}

pub(super) fn is_terminal_status(status: &str) -> bool {
    !matches!(status, "planning" | "working" | "steering")
}

fn extract_prompt_count(summary: &str, key: &str) -> Option<u64> {
    let pat = format!("{key}=");
    let idx = summary.find(&pat)?;
    summary[idx + pat.len()..]
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .parse()
        .ok()
}

pub(crate) fn parse_receipt_summary(raw: &str) -> Value {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return json!({"op":"receipt","args_summary":sanitize_s8(&clip(raw, 120)),"status":"recorded","code":Value::Null,"changed_count":0});
    };
    let op = v["op"].as_str().unwrap_or("action");
    let args = parse_args(&v["args_json"]);
    let res = &v["outcome"]["result"];
    let status = res["status"]
        .as_str()
        .or_else(|| v["status"].as_str())
        .unwrap_or("done");
    let ps = v["prompt_summary"].as_str().unwrap_or("");
    let changed_count = res["evidence"]["changed"]
        .as_array()
        .map(|a| a.len() as u64)
        .or_else(|| res["evidence"]["completed_cells"].as_u64())
        .or_else(|| res["evidence"]["completed"].as_u64())
        .or_else(|| extract_prompt_count(ps, "changed"))
        .or_else(|| extract_prompt_count(ps, "completed"))
        .unwrap_or(0);
    json!({
        "op": op,
        "args_summary": humanize_op(op, &args),
        "status": sanitize_s8(status),
        "code": res["code"].as_str().map(sanitize_s8),
        "changed_count": changed_count,
    })
}

fn sync_entry_from_job(entry: &mut IntentionEntry, job: &Value) {
    entry.rounds = job["rounds"].as_u64().unwrap_or(entry.rounds);
    if let Some(arr) = job["receipts"].as_array() {
        entry.receipts_count = arr.len();
    }
    if job["build_plan"]["kind"] == "blueprint_plan" {
        entry.blocks_verified = job["build_plan"]["verify"]["correct"].as_u64();
        entry.blocks_total = job["build_plan"]["verify"]["total"].as_u64();
        entry.has_voxels = true;
    } else if let Some(s) = job["build_plan"]["summary"].as_str() {
        entry.finishing_summary = Some(sanitize_s8(&clip(s, 180)));
    }
    if let Some(fin) = job["finishing_plan"]["summary"]
        .as_str()
        .or_else(|| job["finishing_plan"]["phase"].as_str())
    {
        entry.finishing_summary = Some(sanitize_s8(&clip(fin, 180)));
    }
    if !is_terminal_status(&entry.status) {
        if job["flight"].is_object() {
            let op = job["flight"]["op"].as_str().unwrap_or("mc.act");
            entry.doing_now = humanize_op(op, &parse_args(&job["flight"]["args_json"]));
        } else if !job["model"].is_null() {
            entry.doing_now = format!("Thinking (planner round {})", entry.rounds.max(1));
        }
    } else {
        entry.doing_now.clear();
    }
    if let Some(q) = job["queue"].as_array() {
        entry.queue_total = q.len();
        entry.next_steps = q
            .iter()
            .take(6)
            .map(|item| {
                humanize_op(
                    item["op"].as_str().unwrap_or("step"),
                    &parse_args(&item["args_json"]),
                )
            })
            .collect();
    } else {
        entry.queue_total = 0;
        entry.next_steps.clear();
    }
}

fn push_bounded<T>(deque: &mut VecDeque<T>, item: T, cap: usize) {
    if deque.len() >= cap {
        deque.pop_front();
    }
    deque.push_back(item);
}

pub(crate) fn ingest_committed_journal(t: &mut Telemetry, journal: &Value, prev: &PrevSnapshot) {
    let events = journal["events"].as_array().cloned().unwrap_or_default();
    let actions = journal["actions"].as_array().cloned().unwrap_or_default();
    let obs_only = !events.is_empty()
        && events.iter().all(|e| e["kind"] == "world.observation")
        && actions.is_empty();

    t.product_stats.commits += 1;
    if let Some(h) = journal["record_hash"].as_str() {
        t.product_stats.last_record_hash = Some(h.to_owned());
    }
    if !journal["usage"].is_null() {
        t.product_stats.last_usage = journal["usage"].clone();
        if !obs_only || t.product_stats.usage_history.is_empty() {
            let kinds: Vec<Value> = events
                .iter()
                .filter_map(|e| e["kind"].as_str().map(|s| json!(s)))
                .collect();
            push_bounded(
                &mut t.product_stats.usage_history,
                json!({"commit":t.product_stats.commits,"compute":journal["usage"]["compute"],"wall_time_us":journal["usage"]["wall_time_us"],"host_bytes":journal["usage"]["host_bytes"],"events":kinds}),
                24,
            );
        }
    }

    let find_or_insert = |list: &mut VecDeque<IntentionEntry>,
                          corr: &str,
                          raw: &str,
                          goal: &str,
                          why: &str|
     -> usize {
        if let Some(idx) = list.iter().position(|e| e.correlation_id == corr) {
            return idx;
        }
        push_bounded(
            list,
            IntentionEntry::new(corr.into(), raw.into(), goal.into(), why.into()),
            32,
        );
        list.len() - 1
    };

    for ev in &events {
        let kind = ev["kind"].as_str().unwrap_or_default();
        let corr = ev["correlation_id"].as_str().unwrap_or_default();
        match kind {
            "user.request" if !corr.is_empty() => {
                let raw = ev["payload"]["intent"]
                    .as_str()
                    .or_else(|| ev["payload"]["text"].as_str())
                    .unwrap_or_default();
                let active_req = t.product["active"]["active_request"]
                    .as_str()
                    .unwrap_or(raw);
                let continuing = !raw.is_empty() && raw != active_req;
                let goal = clean_goal_text(active_req);
                let why = if continuing {
                    format!("Confirmed standing goal (“{}”)", clip(raw, 60))
                } else if let Some(pg) = prev
                    .goal
                    .as_deref()
                    .filter(|g| !g.is_empty() && *g != active_req)
                {
                    format!("New request from you (replaced “{}”)", clean_goal_text(pg))
                } else {
                    "Requested by you".into()
                };
                for ex in t.intentions.iter_mut() {
                    if ex.correlation_id != corr && !is_terminal_status(&ex.status) {
                        ex.status = "superseded".into();
                        ex.doing_now.clear();
                    }
                }
                let idx = find_or_insert(&mut t.intentions, corr, raw, &goal, &why);
                t.intentions[idx].goal = goal;
                t.intentions[idx].why = why;
            }
            "user.steer" if !corr.is_empty() => {
                let st = ev["payload"]["text"].as_str().unwrap_or_default();
                let active_req = t.product["active"]["active_request"].as_str().unwrap_or(st);
                let replaced =
                    ev["payload"]["supersede"] == true || active_req.contains(STEER_REPLACE);
                let goal = clean_goal_text(active_req);
                let label = if replaced {
                    "Goal changed via steer"
                } else {
                    "Refined active goal"
                };
                let why = format!("{label}: “{}”", clip(st, 90));
                let idx = find_or_insert(&mut t.intentions, corr, st, &goal, &why);
                let r = t.intentions[idx].rounds;
                t.intentions[idx].goal = goal;
                t.intentions[idx].why = why;
                t.intentions[idx].status = "steering".into();
                t.intentions[idx].push_transition("steer", label, st, r);
            }
            "host.cancel" => {
                for ex in t.intentions.iter_mut() {
                    if !is_terminal_status(&ex.status) || ex.correlation_id == corr {
                        let r = ex.rounds;
                        ex.status = "cancelled".into();
                        ex.why = "Stopped by owner".into();
                        ex.doing_now.clear();
                        ex.next_steps.clear();
                        ex.queue_total = 0;
                        if ex.outcome.is_empty() {
                            ex.outcome = "Stopped by owner".into();
                        }
                        ex.push_transition(
                            "cancel",
                            "Stopped by owner",
                            "Cancelled in-flight work",
                            r,
                        );
                    }
                }
            }
            "world.surprise" => {
                let detail = sanitize_s8(&format!(
                    "{}: {}",
                    ev["payload"]["reason"].as_str().unwrap_or("surprise"),
                    ev["payload"]["key"].as_str().unwrap_or_default()
                ));
                push_bounded(
                    &mut t.committed_errors,
                    json!({"source":"coworld","severity":"warning","title":"World surprise observed","detail":detail,"correlation_id":corr}),
                    32,
                );
                if let Some(act) = t
                    .intentions
                    .back_mut()
                    .filter(|e| !is_terminal_status(&e.status))
                {
                    act.trouble_count += 1;
                    if act.trouble_level == "none" {
                        act.trouble_level = "retrying".into();
                    }
                    act.trouble_summary = format!("Adapting to world change ({detail})");
                    act.push_transition(
                        "surprise",
                        "World change triggered re-check",
                        &detail,
                        act.rounds,
                    );
                }
            }
            _ => {}
        }
    }

    if !t.product["active"].is_null() {
        let aj = &t.product["active"];
        let corr = aj["correlation"].as_str().unwrap_or_default();
        let val_errs = aj["validation_errors"].as_array().map_or(0, Vec::len);
        let mod_errs = aj["model_errors"].as_u64().unwrap_or(0);
        if val_errs > prev.val_err_len
            || (prev.active_corr.as_deref() != Some(corr) && val_errs > 0)
        {
            let reason = aj["validation_errors"]
                .as_array()
                .and_then(|a| a.last())
                .and_then(|v| v["reason"].as_str())
                .unwrap_or("Plan rejected by validator");
            let clean = sanitize_s8(&clip(reason, 220));
            push_bounded(
                &mut t.committed_errors,
                json!({"source":"product","severity":"warning","title":"Planner draft rejected by validator (re-planning)","detail":clean,"correlation_id":corr}),
                32,
            );
            if let Some(e) = t.intentions.iter_mut().find(|e| e.correlation_id == corr) {
                e.trouble_level = "retrying".into();
                e.trouble_count += 1;
                e.trouble_summary = format!("Re-planning after validator check: {clean}");
                if e.trouble_details.len() < 6 {
                    e.trouble_details.push(clean.clone());
                }
                e.push_transition(
                    "replan",
                    "Re-planning after rejected step",
                    &clean,
                    e.rounds,
                );
            }
        }
        if mod_errs > prev.model_errors
            || (prev.active_corr.as_deref() != Some(corr) && mod_errs > 0)
        {
            let msg = format!("Planner model call failed (attempt {mod_errs})");
            push_bounded(
                &mut t.committed_errors,
                json!({"source":"slow","severity":"warning","title":"Model completion retry","detail":msg,"correlation_id":corr}),
                32,
            );
            if let Some(e) = t.intentions.iter_mut().find(|e| e.correlation_id == corr) {
                e.trouble_level = "retrying".into();
                e.trouble_count += 1;
                e.trouble_summary = msg.clone();
                e.push_transition("retry", "Retrying planner model call", &msg, e.rounds);
            }
        }
    }

    for action in &actions {
        let cap = action["capability"].as_str().unwrap_or_default();
        let corr = action["correlation_id"].as_str().unwrap_or_default();
        let args = &action["args"];
        match cap {
            "product.thought" if !corr.is_empty() => {
                let gt = args["goal_title"].as_str().filter(|s| !s.trim().is_empty());
                let th = args["text"].as_str().filter(|s| !s.trim().is_empty());
                let fb = gt.or(th).unwrap_or("Working on request");
                let idx = find_or_insert(&mut t.intentions, corr, fb, fb, "Requested by you");
                let r = t.intentions[idx].rounds;
                if let Some(g) = gt {
                    let cg = sanitize_s8(&clip(g.trim(), 220));
                    let changed = t.intentions[idx].goal != cg;
                    t.intentions[idx].goal = cg.clone();
                    if changed {
                        t.intentions[idx].push_transition(
                            "goal",
                            "Synthesized goal",
                            th.unwrap_or(&cg),
                            r,
                        );
                    }
                }
                if let Some(tx) = th {
                    t.intentions[idx].intention = sanitize_s8(&clip(tx.trim(), 240));
                }
            }
            "product.report" => {
                let mc = args["mission"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .unwrap_or(corr);
                if !mc.is_empty() {
                    let intent = args["intent"].as_str().unwrap_or("Mission");
                    let idx = find_or_insert(
                        &mut t.intentions,
                        mc,
                        intent,
                        &clean_goal_text(intent),
                        "Requested by you",
                    );
                    let status = args["status"].as_str().unwrap_or("working");
                    t.intentions[idx].status = status.into();
                    t.intentions[idx].rounds =
                        args["rounds"].as_u64().unwrap_or(t.intentions[idx].rounds);
                    t.intentions[idx].receipts_count = args["receipts"]
                        .as_u64()
                        .map(|n| n as usize)
                        .unwrap_or(t.intentions[idx].receipts_count);
                    if let Some(d) = args["progress"]["done"].as_u64() {
                        t.intentions[idx].done = d;
                    }
                    if let Some(tot) = args["progress"]["total"].as_u64() {
                        t.intentions[idx].total = tot.max(1);
                    }
                    if let Some(u) = args["progress"]["unit"].as_str() {
                        t.intentions[idx].unit = u.into();
                    }
                    if let Some(p) = args["progress"]["phase"].as_str() {
                        t.intentions[idx].phase = p.into();
                    }
                    if matches!(
                        status,
                        "needs_help" | "refused" | "bounded" | "uncertain" | "failed"
                    ) {
                        let sum = match status {
                            "needs_help" => "Planner unavailable or needs owner input",
                            "refused" => "Plan refused by safety/skill validator",
                            "bounded" => "Reached 64-round safety bound",
                            "uncertain" => "Adapter transport outcome uncertain",
                            _ => "Mission halted with error",
                        };
                        t.intentions[idx].trouble_level = "blocked".into();
                        t.intentions[idx].trouble_count = t.intentions[idx].trouble_count.max(1);
                        t.intentions[idx].trouble_summary = sum.into();
                        push_bounded(
                            &mut t.committed_errors,
                            json!({"source":"product","severity":"error","title":sum,"detail":format!("Goal: {}", sanitize_s8(&t.intentions[idx].goal)),"correlation_id":mc}),
                            32,
                        );
                    } else if matches!(status, "done" | "answered")
                        && t.intentions[idx].trouble_level == "retrying"
                    {
                        t.intentions[idx].trouble_summary = format!(
                            "Resolved after {} adjustment(s)",
                            t.intentions[idx].trouble_count
                        );
                    }
                }
            }
            "minecraft.act" | "actor.assign_program" if !corr.is_empty() => {
                let op = args["op"].as_str().unwrap_or(cap);
                let parsed = parse_args(&args["args_json"]);
                let human = humanize_op(op, &parsed);
                let idx =
                    find_or_insert(&mut t.intentions, corr, &human, &human, "Requested by you");
                t.intentions[idx].doing_now = human;
                if matches!(
                    op,
                    "mc.place"
                        | "place"
                        | "mc.fill_area"
                        | "fill_area"
                        | "mc.blueprint"
                        | "blueprint"
                ) || (op == "actor.assign_program" && parsed["program"] == "build_plan")
                {
                    t.intentions[idx].has_voxels = true;
                }
            }
            "face.say" if !corr.is_empty() => {
                if let Some(txt) = args["text"].as_str()
                    && let Some(e) = t.intentions.iter_mut().find(|e| e.correlation_id == corr)
                    && (txt != "I'm checking that now." || e.outcome.is_empty())
                {
                    e.outcome = sanitize_s8(&clip(txt, 240));
                }
            }
            _ => {}
        }
    }

    let active_corr = t.product["active"]["correlation"]
        .as_str()
        .map(str::to_owned);
    let settled_corr = t.product["settled"]["correlation"]
        .as_str()
        .map(str::to_owned);
    for entry in t.intentions.iter_mut() {
        if Some(entry.correlation_id.as_str()) == active_corr.as_deref() {
            sync_entry_from_job(entry, &t.product["active"]);
        } else {
            if !is_terminal_status(&entry.status) {
                entry.status = if Some(entry.correlation_id.as_str()) == settled_corr.as_deref() {
                    "done".into()
                } else {
                    "settled".into()
                };
            }
            if Some(entry.correlation_id.as_str()) == settled_corr.as_deref() {
                sync_entry_from_job(entry, &t.product["settled"]);
            }
            entry.doing_now.clear();
            entry.next_steps.clear();
            entry.queue_total = 0;
        }
    }
}

pub(crate) fn deck_meta(t: &Telemetry, factory_tasks: &Value) -> Value {
    let paused = t.paused.load(Ordering::SeqCst);
    let busy = !t.product.is_null() && !t.product["active"].is_null();
    let active_corr = t.product["active"]["correlation"].as_str();
    let current = active_corr
        .and_then(|c| t.intentions.iter().rfind(|e| e.correlation_id == c))
        .or_else(|| t.intentions.back());
    let previous_goal = t
        .intentions
        .iter()
        .rev()
        .skip(usize::from(current.is_some()))
        .map(|e| e.goal.clone())
        .next();

    let mut also_doing: Vec<String> = Vec::new();
    if t.product["factory_trial"].is_array() {
        also_doing.push("Testing synthesized skill trial".into());
    }
    if let Some(tasks) = factory_tasks.as_array() {
        let active_tasks = tasks
            .iter()
            .filter(|tk| {
                !matches!(
                    tk["status"].as_str(),
                    Some("installed" | "done" | "rejected" | "cancelled" | "failed")
                )
            })
            .count();
        if active_tasks > 0 {
            also_doing.push(format!("{active_tasks} Factory skill task(s) queued"));
        }
    }

    let pip_state = if let Some(cur) = current {
        let status = if paused {
            "paused"
        } else if busy {
            cur.status.as_str()
        } else if is_terminal_status(&cur.status) {
            cur.status.as_str()
        } else {
            "idle"
        };
        json!({
            "busy": busy, "paused": paused, "active_correlation": active_corr, "status": status,
            "goal": cur.goal, "intention": cur.intention, "why": cur.why,
            "doing_now": if paused { "Paused by owner".to_string() } else if busy { cur.doing_now.clone() } else { String::new() },
            "progress": {"done":cur.done,"total":cur.total,"unit":cur.unit,"phase":cur.phase,"rounds":cur.rounds,"receipts_count":cur.receipts_count,"blocks_verified":cur.blocks_verified,"blocks_total":cur.blocks_total},
            "trouble": {"level":cur.trouble_level,"count":cur.trouble_count,"summary":cur.trouble_summary,"details":cur.trouble_details},
            "next_steps": if busy { cur.next_steps.clone() } else { Vec::<String>::new() },
            "queue_total": if busy { cur.queue_total } else { 0 },
            "finishing_summary": cur.finishing_summary, "also_doing": also_doing, "previous_goal": previous_goal, "outcome": cur.outcome,
        })
    } else {
        json!({
            "busy": busy, "paused": paused, "active_correlation": active_corr, "status": if paused { "paused" } else { "idle" },
            "goal": t.product["goal"].as_str().map(clean_goal_text), "intention": "Awaiting your instruction", "why": "Standing by in world",
            "doing_now": if paused { "Paused by owner" } else { "" },
            "progress": {"done":0,"total":1,"unit":"steps","phase":"idle","rounds":0,"receipts_count":0,"blocks_verified":Value::Null,"blocks_total":Value::Null},
            "trouble": {"level":"none","count":0,"summary":"","details":[]},
            "next_steps": [], "queue_total": 0, "finishing_summary": Value::Null, "also_doing": also_doing, "previous_goal": Value::Null, "outcome": "",
        })
    };

    let intentions: Vec<Value> = t.intentions.iter().rev().map(|e| e.to_json()).collect();
    let mut errors: Vec<Value> = Vec::new();
    for e in t.runtime_errors.iter().rev() {
        if errors.len() < 48 {
            errors.push(e.clone());
        }
    }
    for e in t.committed_errors.iter().rev() {
        if errors.len() < 48 {
            errors.push(e.clone());
        }
    }
    json!({"paused": paused, "pip_state": pip_state, "intentions": intentions, "errors": errors})
}
