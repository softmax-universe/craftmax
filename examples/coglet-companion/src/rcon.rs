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
        if self.text.is_empty() {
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
    phases: HashMap<String, Phase>,
    order: Vec<String>,
    desired: Option<DesiredHud>,
    expires_at: Option<Instant>,
    last_sent: Option<DesiredHud>,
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
        let state = Arc::new(Mutex::new(HudState {
            phases: HashMap::new(),
            order: Vec::new(),
            desired: None,
            expires_at: None,
            last_sent: None,
        }));
        let notify = Arc::new(Notify::new());
        let actor_state = state.clone();
        let actor_notify = notify.clone();
        tokio::spawn(async move {
            run_actor(host, port, password, actor_state, actor_notify).await;
        });
        Some(Self { state, notify })
    }

    pub(crate) fn update(&self, body: &str, hud_state: &str, text: &str, turn: Option<&str>) {
        if !body.starts_with("h_")
            || body.len() > 80
            || !body
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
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
        let (mood, formatted) = format_hud(hud_state, text);
        let next = DesiredHud {
            body: body.into(),
            mood: mood.into(),
            text: formatted,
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
                if let Some(prev) = &g.desired
                    && !prev.text.is_empty()
                {
                    g.desired = Some(DesiredHud {
                        body: prev.body.clone(),
                        mood: "idle".into(),
                        text: String::new(),
                    });
                }
            }
            let send = g.desired.as_ref().and_then(|d| {
                if let Some(prev) = g.last_sent.as_ref()
                    && prev.body != d.body
                    && !prev.text.is_empty()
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
                let ok = write_packet(stream, req_id, 2, &target.command())
                    .await
                    .is_ok()
                    && read_packet(stream).await.is_ok();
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
                }
            }
            None => notify.notified().await,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn format_hud_sanitizes_mood_and_empty_fallbacks() {
        assert_eq!(
            format_hud("listening", ""),
            ("listening", "🎙 Listening…".into())
        );
        assert_eq!(
            format_hud("partial", "hello\n§a world"),
            ("listening", "🎙 hello world ▌".into())
        );
        assert_eq!(
            format_hud("sending", ""),
            ("thinking", "🎙 Thinking…".into())
        );
        assert_eq!(
            format_hud("final", "Come here"),
            ("working", "🎙 Come here".into())
        );
        assert_eq!(format_hud("clear", "ignored"), ("idle", String::new()));
        assert_eq!(
            normalize_turn(Some("11111111-1111-1111-1111-111111111111")),
            Some("11111111111111111111111111111111".into())
        );
    }

    #[tokio::test]
    async fn rcon_auth_and_hud_fencing_deliver_loopback_commands() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let received = Arc::new(Mutex::new(Vec::<String>::new()));
        let rec_clone = received.clone();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let (id, kind, pass) = read_packet(&mut sock).await.unwrap();
            assert_eq!((kind, pass.as_str()), (3, "pw"));
            // Emit type=0 value before type=2 auth response per Source RCON spec.
            write_packet(&mut sock, id, 0, "").await.unwrap();
            write_packet(&mut sock, id, 2, "").await.unwrap();
            while let Ok((cid, ckind, cmd)) = read_packet(&mut sock).await {
                if ckind == 2 {
                    rec_clone.lock().unwrap().push(cmd);
                    let _ = write_packet(&mut sock, cid, 0, "helper: HUD updated").await;
                }
            }
        });
        let state = Arc::new(Mutex::new(HudState {
            phases: HashMap::new(),
            order: Vec::new(),
            desired: None,
            expires_at: None,
            last_sent: None,
        }));
        let notify = Arc::new(Notify::new());
        tokio::spawn(run_actor(
            "127.0.0.1".into(),
            port,
            "pw".into(),
            state.clone(),
            notify.clone(),
        ));
        let hud = RconHud { state, notify };
        let turn = "11111111-1111-1111-1111-111111111111";
        hud.update("h_pip", "partial", "remove tree", Some(turn));
        tokio::time::sleep(Duration::from_millis(80)).await;
        hud.clear_turn("h_pip", Some("11111111111111111111111111111111"));
        tokio::time::sleep(Duration::from_millis(80)).await;
        // Post-admission hyphenated `final` for cleared turn must be fenced.
        hud.update("h_pip", "final", "remove tree", Some(turn));
        tokio::time::sleep(Duration::from_millis(80)).await;
        // Switching helper bodies clears previous active body before displaying the new one.
        let before = hud.state.lock().unwrap().expires_at;
        hud.update(
            "h_pip",
            "partial",
            "first helper",
            Some("22222222-2222-2222-2222-222222222222"),
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
        let first_exp = hud.state.lock().unwrap().expires_at;
        hud.update(
            "h_pip",
            "partial",
            "first helper",
            Some("22222222-2222-2222-2222-222222222222"),
        );
        let refreshed_exp = hud.state.lock().unwrap().expires_at;
        assert!(refreshed_exp > first_exp && first_exp > before);
        tokio::time::sleep(Duration::from_millis(40)).await;
        hud.update(
            "h_dot",
            "partial",
            "second helper",
            Some("33333333-3333-3333-3333-333333333333"),
        );
        tokio::time::sleep(Duration::from_millis(80)).await;
        let cmds = received.lock().unwrap().clone();
        assert_eq!(
            cmds,
            vec![
                "helper hud h_pip --mood listening 🎙 remove tree ▌",
                "helper hud h_pip --mood idle clear",
                "helper hud h_pip --mood listening 🎙 first helper ▌",
                "helper hud h_pip --mood idle clear",
                "helper hud h_dot --mood listening 🎙 second helper ▌",
            ]
        );
    }

    #[tokio::test]
    async fn final_hud_displays_transcript_for_at_least_two_seconds_across_updates() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let received = Arc::new(Mutex::new(Vec::<String>::new()));
        let rec_clone = received.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let Ok((id, kind, pass)) = read_packet(&mut sock).await else {
                    continue;
                };
                assert_eq!((kind, pass.as_str()), (3, "pw"));
                write_packet(&mut sock, id, 0, "").await.unwrap();
                write_packet(&mut sock, id, 2, "").await.unwrap();
                loop {
                    let mut len_buf = [0u8; 4];
                    if sock.read_exact(&mut len_buf).await.is_err() {
                        break;
                    }
                    let len = i32::from_le_bytes(len_buf);
                    let mut body = vec![0u8; len as usize];
                    if sock.read_exact(&mut body).await.is_err() {
                        break;
                    }
                    let cid = i32::from_le_bytes(body[0..4].try_into().unwrap());
                    let ckind = i32::from_le_bytes(body[4..8].try_into().unwrap());
                    let cmd = String::from_utf8_lossy(&body[8..body.len().saturating_sub(2)])
                        .into_owned();
                    if ckind == 2 {
                        rec_clone.lock().unwrap().push(cmd);
                        let _ = write_packet(&mut sock, cid, 0, "helper: HUD updated").await;
                    }
                }
            }
        });
        let state = Arc::new(Mutex::new(HudState {
            phases: HashMap::new(),
            order: Vec::new(),
            desired: None,
            expires_at: None,
            last_sent: None,
        }));
        let notify = Arc::new(Notify::new());
        tokio::spawn(run_actor(
            "127.0.0.1".into(),
            port,
            "pw".into(),
            state.clone(),
            notify.clone(),
        ));
        let hud = RconHud { state, notify };
        let turn = "44444444444444444444444444444444";
        hud.update("h_pip", "partial", "Trip come here", Some(turn));
        hud.update("h_pip", "final", "Trip come here", Some(turn));
        hud.update("h_pip", "final", "Trip come here", Some(turn));
        tokio::time::sleep(Duration::from_millis(2100)).await;
        assert!(
            !received
                .lock()
                .unwrap()
                .iter()
                .any(|cmd| cmd.ends_with(" clear")),
            "final HUD cleared before 2s hold: {:?}",
            *received.lock().unwrap()
        );
        let deadline = tokio::time::Instant::now() + Duration::from_millis(2500);
        while received.lock().unwrap().last().map(String::as_str)
            != Some("helper hud h_pip --mood idle clear")
            && tokio::time::Instant::now() < deadline
        {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(
            received
                .lock()
                .unwrap()
                .iter()
                .any(|cmd| cmd == "helper hud h_pip --mood working 🎙 Trip come here"),
            "missing final transcript command: {:?}",
            *received.lock().unwrap()
        );
        assert_eq!(
            received.lock().unwrap().last().map(String::as_str),
            Some("helper hud h_pip --mood idle clear")
        );
    }
}
