//! Bounded loopback Source-RCON HUD projection (`/helper hud <bodyId> ...`).
use crate::Result;
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    sync::Notify,
    time::Instant,
};

const MAX_CMD_BYTES: usize = 1400;
const HUD_TTL: Duration = Duration::from_secs(3);
const IO_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, PartialEq, Eq, Debug)]
struct DesiredHud {
    body: String,
    mood: String,
    text: String,
}

impl DesiredHud {
    fn command(&self) -> String {
        if self.mood == "off" {
            format!("helper hud {} --mood idle off", self.body)
        } else if self.text.is_empty() {
            format!("helper hud {} --mood idle clear", self.body)
        } else {
            format!(
                "helper hud {} --mood {} {}",
                self.body, self.mood, self.text
            )
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Phase {
    Listening = 1,
    Partial = 2,
    Sending = 3,
    Final = 4,
    Clear = 5,
}

struct HudState {
    external_face: bool,
    bound_body: Option<String>,
    phases: HashMap<String, Phase>,
    order: Vec<String>,
    desired: Option<DesiredHud>,
    expires_at: Option<Instant>,
    last_sent: Option<DesiredHud>,
    /// Persistent complex-goal projection (no TTL). Voice PTT states temporarily
    /// take precedence; once voice clears/expires the HUD falls back to this.
    goal: Option<DesiredHud>,
    /// Complex goal owner: (body, mission correlation, sanitized title).
    goal_title: Option<(String, String, String)>,
}

impl HudState {
    fn new() -> Self {
        Self {
            external_face: false,
            bound_body: None,
            phases: HashMap::new(),
            order: Vec::new(),
            desired: None,
            expires_at: None,
            last_sent: None,
            goal: None,
            goal_title: None,
        }
    }
    /// What the HUD shows when no voice state is active for `body`.
    fn resting(&self, body: &str) -> DesiredHud {
        match &self.goal {
            Some(goal) if goal.body == body => goal.clone(),
            _ => DesiredHud {
                body: body.into(),
                mood: "idle".into(),
                text: String::new(),
            },
        }
    }
}

/// Matches `FabricHud.bubbleText`'s 27 code point budget.
pub(crate) const GOAL_MAX_CHARS: usize = 27;

/// Movement-only goals stay silent over Pip's head (movement is already visible).
pub(crate) fn is_trivial_goal(title: &str) -> bool {
    const MOVES: &[&str] = &[
        "come",
        "coming",
        "follow",
        "following",
        "go",
        "going",
        "move",
        "moving",
        "walk",
        "walking",
        "run",
        "running",
        "stay",
        "wait",
        "stop",
        "return",
        "back",
    ];
    const FILLER: &[&str] = &[
        "here", "there", "to", "the", "a", "me", "you", "my", "your", "owner", "player", "us",
        "over", "near", "nearby", "close", "closer", "with", "along", "side", "behind", "after",
        "please", "pip", "now", "again", "and", "at", "up", "next", "by", "toward", "towards",
        "location", "position", "spot", "him", "her", "them",
    ];
    let lower = title.to_lowercase();
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|w| !w.is_empty())
        .collect();
    words.is_empty()
        || (words.iter().any(|w| MOVES.contains(w))
            && words
                .iter()
                .all(|w| MOVES.contains(w) || FILLER.contains(w)))
}

#[derive(Clone)]
pub(crate) struct RconHud {
    state: Arc<Mutex<HudState>>,
    notify: Arc<Notify>,
}

pub(crate) fn normalize_turn(turn: Option<&str>) -> Option<String> {
    turn.map(|t| t.replace('-', "")).filter(|t| !t.is_empty())
}

pub(crate) fn sanitize_text(text: &str, max_chars: usize) -> String {
    let mut clean = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c == '§' {
            let _ = chars.next();
            clean.push(' ');
        } else if c.is_control() || matches!(c, '\u{2028}' | '\u{2029}') {
            clean.push(' ');
        } else {
            clean.push(c);
        }
    }
    let collapsed = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() <= max_chars {
        return collapsed;
    }
    let head: String = collapsed
        .chars()
        .take(max_chars.saturating_sub(1))
        .collect();
    if let Some(pos) = head.rfind(' ')
        && pos > 0
    {
        format!("{}…", head[..pos].trim_end())
    } else {
        format!("{head}…")
    }
}

pub(crate) fn format_hud(state: &str, text: &str) -> (&'static str, String) {
    let words = sanitize_text(text, 44);
    match state {
        "listening" => ("listening", "🎙 Listening…".into()),
        "partial" => (
            "listening",
            if words.is_empty() {
                "🎙 Listening…".into()
            } else {
                format!("🎙 {words} ▌")
            },
        ),
        "sending" => (
            "thinking",
            if words.is_empty() {
                "🎙 Thinking…".into()
            } else {
                format!("🎙 {words}")
            },
        ),
        "final" | "sent" => (
            "working",
            if words.is_empty() {
                "🎙 Sent".into()
            } else {
                format!("🎙 {words}")
            },
        ),
        _ => ("idle", String::new()),
    }
}

impl RconHud {
    pub(crate) fn from_env() -> Option<Self> {
        let port: u16 = std::env::var("RCON_PORT")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .and_then(|s| s.parse().ok())?;
        let password = std::env::var("RCON_PASSWORD")
            .ok()
            .filter(|s| !s.is_empty())?;
        let raw_host = std::env::var("MC_HOST")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "127.0.0.1".into());
        let host = raw_host
            .strip_prefix('[')
            .and_then(|s| s.strip_suffix(']'))
            .unwrap_or(&raw_host)
            .to_string();
        if !matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1") {
            return None;
        }
        let state = Arc::new(Mutex::new(HudState::new()));
        let notify = Arc::new(Notify::new());
        let actor_state = state.clone();
        let actor_notify = notify.clone();
        tokio::spawn(async move {
            run_actor(host, port, password, actor_state, actor_notify).await;
        });
        Some(Self { state, notify })
    }

    /// Synchronize presence even before a helper has been selected. Rebinding while
    /// present must also install adapter silent mode on the new helper.
    pub(crate) fn set_external_face(&self, body: Option<&str>, present: bool) {
        let Ok(mut g) = self.state.lock() else {
            return;
        };
        let body = body.filter(|b| valid_body(b));
        let changed = g.external_face != present;
        let rebound = body.is_some() && g.bound_body.as_deref() != body;
        g.external_face = present;
        if let Some(body) = body {
            g.bound_body = Some(body.into());
        }
        if !changed && !rebound {
            return;
        }
        g.expires_at = None;
        g.goal = None;
        g.goal_title = None;
        if let Some(body) = g.bound_body.clone() {
            g.desired = Some(DesiredHud {
                body,
                mood: if present { "off" } else { "idle" }.into(),
                text: String::new(),
            });
            self.notify.notify_one();
        }
    }

    pub(crate) fn update(&self, body: &str, hud_state: &str, text: &str, turn: Option<&str>) {
        if !valid_body(body) {
            return;
        }
        let phase = match hud_state {
            "listening" => Phase::Listening,
            "partial" => Phase::Partial,
            "sending" => Phase::Sending,
            "final" | "sent" => Phase::Final,
            "clear" => Phase::Clear,
            _ => return,
        };
        let mut guard = match self.state.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if let Some(key) = normalize_turn(turn) {
            let prev = guard.phases.get(&key).copied();
            if let Some(prev) = prev {
                if prev == Phase::Clear && phase != Phase::Listening {
                    return;
                }
                if phase < prev && phase != Phase::Listening {
                    return;
                }
            } else if guard.phases.len() >= 256 {
                if let Some(old) = guard.order.first().cloned() {
                    guard.order.remove(0);
                    guard.phases.remove(&old);
                }
            }
            if !guard.phases.contains_key(&key) {
                guard.order.push(key.clone());
            }
            guard.phases.insert(key, phase);
        }
        if guard.external_face {
            return;
        }
        let (mood, formatted) = format_hud(hud_state, text);
        let next = if phase == Phase::Clear {
            guard.resting(body) // Voice ended: fall back to the active complex goal.
        } else {
            DesiredHud {
                body: body.into(),
                mood: mood.into(),
                text: formatted,
            }
        };
        if next.command().len() > MAX_CMD_BYTES {
            return;
        }
        let changed = guard.desired.as_ref() != Some(&next);
        let needs_send = changed || guard.last_sent.as_ref() != Some(&next);
        if phase == Phase::Clear {
            guard.desired = Some(next);
            guard.expires_at = None;
        } else {
            guard.desired = Some(next);
            guard.expires_at = Some(Instant::now() + HUD_TTL);
        }
        if needs_send {
            drop(guard);
            self.notify.notify_one();
        }
    }

    pub(crate) fn clear_turn(&self, body: &str, turn: Option<&str>) {
        self.update(body, "clear", "", turn);
    }

    /// Project (or clear) the active complex goal over a helper's head.
    ///
    /// `mood` is `working` or `snag`; trivial movement-only titles and `None`
    /// clear the goal projection instead. `snag` shows `Paused`. While a voice
    /// state is active (`expires_at` pending) the goal is only recorded; the
    /// actor/`update(clear)` falls back to it when voice ends.
    pub(crate) fn set_goal(&self, body: &str, mood: &str, goal_title: Option<&str>) {
        if !valid_body(body) {
            return;
        }
        let title = goal_title
            .map(|t| sanitize_text(t, GOAL_MAX_CHARS))
            .filter(|t| !t.is_empty() && !is_trivial_goal(t));
        let Ok(mut guard) = self.state.lock() else {
            return;
        };
        if guard.external_face {
            return;
        }
        let goal = title.map(|title| match mood {
            "snag" => DesiredHud {
                body: body.into(),
                mood: "snag".into(),
                text: "Paused".into(),
            },
            _ => DesiredHud {
                body: body.into(),
                mood: "working".into(),
                text: title,
            },
        });
        self.apply_goal(&mut guard, body, goal);
    }

    fn apply_goal(&self, guard: &mut HudState, body: &str, goal: Option<DesiredHud>) {
        if goal.is_none() && guard.goal.is_none() {
            return; // Nothing was projected, so nothing to clear.
        }
        guard.goal = goal;
        if guard.expires_at.is_some() {
            return; // Voice HUD is showing; fall back when it ends.
        }
        let next = guard.resting(body);
        if guard.desired.as_ref() == Some(&next) && guard.last_sent.as_ref() == Some(&next) {
            return;
        }
        guard.desired = Some(next);
        self.notify.notify_one();
    }

    /// Host step progress is advisory, never a committed product report.
    pub(crate) fn plan_progress(&self, body: &str, mission: &str, done: usize, total: usize) {
        let Ok(mut guard) = self.state.lock() else {
            return;
        };
        if guard.external_face {
            return;
        }
        let Some((b, m, title)) = &guard.goal_title else {
            return;
        };
        if b != body || m != mission {
            return;
        }
        // Put counters first so long titles cannot truncate the changing progress.
        let text = sanitize_text(&format!("{done}/{total} · {title}"), GOAL_MAX_CHARS);
        self.apply_goal(
            &mut guard,
            body,
            Some(DesiredHud {
                body: body.into(),
                mood: "working".into(),
                text,
            }),
        );
    }

    /// Drop any goal projection for `body` (e.g. helper deselected).
    pub(crate) fn clear_goal(&self, body: &str) {
        if let Ok(mut guard) = self.state.lock() {
            guard.goal_title = None;
            if guard.goal.as_ref().is_some_and(|g| g.body == body) {
                self.apply_goal(&mut guard, body, None);
            }
        }
    }

    /// Observe committed `product.thought` / `product.report` actions.
    pub(crate) fn observe_journal(&self, body: &str, journal: &serde_json::Value) {
        for action in journal["actions"].as_array().into_iter().flatten() {
            let args = &action["args"];
            match action["capability"].as_str() {
                Some("product.thought") => {
                    let Some(title) = args["goal_title"].as_str() else {
                        continue;
                    };
                    let title = sanitize_text(title, GOAL_MAX_CHARS);
                    if title.is_empty() || is_trivial_goal(&title) {
                        continue;
                    }
                    let mission = action["correlation_id"].as_str().unwrap_or_default();
                    if let Ok(mut g) = self.state.lock() {
                        if g.external_face {
                            continue;
                        }
                        g.goal_title = Some((body.into(), mission.into(), title.clone()));
                    }
                    self.set_goal(body, "working", Some(&title));
                }
                Some("product.report") => {
                    let mission = args["mission"].as_str().unwrap_or_default();
                    let owned = self.state.lock().ok().and_then(|g| {
                        g.goal_title
                            .clone()
                            .filter(|(b, m, _)| b == body && m == mission)
                    });
                    let Some((_, _, title)) = owned else {
                        continue; // Not the mission owning the projected goal.
                    };
                    match args["intent_status"].as_str() {
                        Some("working") => self.set_goal(body, "working", Some(&title)),
                        Some("needs_help") => self.set_goal(body, "snag", Some(&title)),
                        Some("done" | "failed" | "cancelled" | "idle") => self.clear_goal(body),
                        _ => {}
                    }
                }
                _ => {}
            }
        }
    }
}

fn valid_body(body: &str) -> bool {
    body.starts_with("h_")
        && body.len() <= 80
        && body
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

async fn write_packet(stream: &mut TcpStream, id: i32, kind: i32, payload: &str) -> Result<()> {
    let bytes = payload.as_bytes();
    let len = i32::try_from(bytes.len() + 10).map_err(|_| "RCON packet overflow")?;
    let mut buf = Vec::with_capacity(bytes.len() + 14);
    buf.extend_from_slice(&len.to_le_bytes());
    buf.extend_from_slice(&id.to_le_bytes());
    buf.extend_from_slice(&kind.to_le_bytes());
    buf.extend_from_slice(bytes);
    buf.extend_from_slice(&[0, 0]);
    tokio::time::timeout(IO_TIMEOUT, stream.write_all(&buf))
        .await
        .map_err(|_| "RCON write timeout")?
        .map_err(|e| e.to_string())
}

async fn read_packet(stream: &mut TcpStream) -> Result<(i32, i32, String)> {
    let mut len_buf = [0u8; 4];
    tokio::time::timeout(IO_TIMEOUT, stream.read_exact(&mut len_buf))
        .await
        .map_err(|_| "RCON read timeout")?
        .map_err(|e| e.to_string())?;
    let len = i32::from_le_bytes(len_buf);
    if !(10..=8192).contains(&len) {
        return Err("invalid RCON length".into());
    }
    let mut body = vec![0u8; len as usize];
    tokio::time::timeout(IO_TIMEOUT, stream.read_exact(&mut body))
        .await
        .map_err(|_| "RCON body timeout")?
        .map_err(|e| e.to_string())?;
    let id = i32::from_le_bytes(body[0..4].try_into().unwrap());
    let kind = i32::from_le_bytes(body[4..8].try_into().unwrap());
    let text = String::from_utf8_lossy(&body[8..body.len().saturating_sub(2)]).into_owned();
    Ok((id, kind, text))
}

async fn connect_rcon(host: &str, port: u16, password: &str) -> Result<TcpStream> {
    let addr: SocketAddr = tokio::time::timeout(IO_TIMEOUT, tokio::net::lookup_host((host, port)))
        .await
        .map_err(|_| "RCON lookup timeout")?
        .map_err(|e| e.to_string())?
        .find(|a| a.ip().is_loopback())
        .ok_or("RCON host must resolve to loopback")?;
    let mut stream = tokio::time::timeout(IO_TIMEOUT, TcpStream::connect(addr))
        .await
        .map_err(|_| "RCON connect timeout")?
        .map_err(|e| e.to_string())?;
    write_packet(&mut stream, 1, 3, password).await?;
    for _ in 0..8 {
        let (id, kind, _) = read_packet(&mut stream).await?;
        if id == -1 {
            return Err("RCON auth failed".into());
        }
        if kind == 2 && id == 1 {
            return Ok(stream);
        }
    }
    Err("RCON auth response absent".into())
}
async fn run_actor(
    host: String,
    port: u16,
    password: String,
    state: Arc<Mutex<HudState>>,
    notify: Arc<Notify>,
) {
    let mut conn: Option<TcpStream> = None;
    let mut req_id = 10i32;
    // Adapter lifecycle resets can erase HUD state without changing the body ID.
    // Reconcile the desired presentation periodically, also retrying failed writes
    // and command refusals while the helper/owner is temporarily unavailable.
    let mut refresh = tokio::time::interval(IO_TIMEOUT);
    refresh.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    refresh.tick().await;
    loop {
        let (pending, expiry) = {
            let mut g = match state.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            if let Some(deadline) = g.expires_at
                && Instant::now() >= deadline
            {
                g.expires_at = None;
                if let Some(prev) = g.desired.clone()
                    && !prev.text.is_empty()
                {
                    g.desired = Some(g.resting(&prev.body));
                }
            }
            let send = g.desired.as_ref().and_then(|d| {
                if let Some(prev) = g.last_sent.as_ref()
                    && prev.body != d.body
                    && (!prev.text.is_empty() || prev.mood == "off")
                {
                    return Some(DesiredHud {
                        body: prev.body.clone(),
                        mood: "idle".into(),
                        text: String::new(),
                    });
                }
                (g.last_sent.as_ref() != Some(d)).then(|| d.clone())
            });
            (send, g.expires_at)
        };
        if let Some(target) = pending {
            if conn.is_none() {
                conn = connect_rcon(&host, port, &password).await.ok();
            }
            if let Some(stream) = conn.as_mut() {
                req_id = req_id.wrapping_add(1).max(2);
                let ok = if write_packet(stream, req_id, 2, &target.command())
                    .await
                    .is_ok()
                {
                    read_packet(stream).await.is_ok_and(|(_, _, reply)| {
                        // Paper succeeds without output; Fabric acknowledges explicitly.
                        // Refusals must not retire the previous body's pending clear.
                        reply.is_empty() || reply.contains("helper: HUD updated")
                    })
                } else {
                    false
                };
                if ok {
                    if let Ok(mut g) = state.lock() {
                        g.last_sent = Some(target);
                    }
                    continue;
                }
                conn = None;
            }
        }
        match expiry {
            Some(deadline) => {
                tokio::select! {
                    _ = notify.notified() => {}
                    _ = tokio::time::sleep_until(deadline) => {}
                    _ = refresh.tick() => {
                        if let Ok(mut g) = state.lock() {
                            if g.expires_at.is_none() && g.desired.as_ref().is_some_and(|d| d.text.is_empty())
                                && g.last_sent == g.desired { g.last_sent = None; }
                        }
                    }
                }
            }
            None => tokio::select! {
                _ = notify.notified() => {}
                _ = refresh.tick() => {
                    if let Ok(mut g) = state.lock() {
                            if g.expires_at.is_none() && g.desired.as_ref().is_some_and(|d| d.text.is_empty())
                                && g.last_sent == g.desired { g.last_sent = None; }
                        }
                }
            },
        }
    }
}
#[cfg(test)]
mod tests;
