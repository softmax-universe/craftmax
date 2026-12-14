//! Bounded wire input. Acceptance is not evidence of any world effect.
use serde::Deserialize;
use std::io::{self, BufRead};

pub const MAX_LINE: usize = 4096;
#[derive(Debug, Deserialize)]
pub struct Command {
    pub id: String,
    pub deadline_ms: u64,
    #[serde(flatten)]
    pub action: Action,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Join {
        address: String,
        username: String,
    },
    Chat {
        text: String,
    },
    Walk {
        direction: Direction,
        duration_ms: u64,
    },
    Look {
        yaw: f32,
        pitch: f32,
    },
    Point {
        x: f64,
        y: f64,
        z: f64,
    },
    Shutdown,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    Forward,
    Backward,
    Left,
    Right,
}

pub fn parse(line: &[u8]) -> Result<Command, String> {
    if line.len() > MAX_LINE {
        return Err("line_too_long".into());
    }
    // Flatten + internally tagged unit variants do not reject unknown fields
    // consistently in serde. Check the wire key set explicitly as well.
    let value: serde_json::Value = serde_json::from_slice(line).map_err(|_| "invalid_command")?;
    let object = value.as_object().ok_or("invalid_command")?;
    let args: &[&str] = match value["op"].as_str() {
        Some("join") => &["address", "username"],
        Some("chat") => &["text"],
        Some("walk") => &["direction", "duration_ms"],
        Some("look") => &["yaw", "pitch"],
        Some("point") => &["x", "y", "z"],
        Some("shutdown") => &[],
        _ => return Err("invalid_command".into()),
    };
    if object
        .keys()
        .any(|k| !["id", "deadline_ms", "op"].contains(&k.as_str()) && !args.contains(&k.as_str()))
    {
        return Err("invalid_command".into());
    }
    let c: Command = serde_json::from_slice(line).map_err(|_| "invalid_command")?;
    if c.id.is_empty()
        || c.id.len() > 64
        || !c
            .id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
    {
        return Err("invalid_id".into());
    }
    if !(1..=60_000).contains(&c.deadline_ms) {
        return Err("invalid_deadline".into());
    }
    let valid = match &c.action {
        Action::Join { address, username } => {
            // Deliberately numeric loopback only: offline identity is not authentication;
            // no DNS, SRV, arbitrary hosts, or account credentials in this test tool.
            address
                .parse::<std::net::SocketAddr>()
                .is_ok_and(|a| a.ip().is_loopback() && a.port() != 0)
                && (1..=16).contains(&username.len())
                && username
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
        }
        Action::Chat { text } => {
            !text.is_empty() && text.len() <= 256 && !text.chars().any(char::is_control)
        }
        Action::Walk { duration_ms, .. } => {
            (1..=5000).contains(duration_ms) && *duration_ms < c.deadline_ms
        }
        Action::Look { yaw, pitch } => {
            yaw.is_finite() && pitch.is_finite() && yaw.abs() <= 180. && pitch.abs() <= 90.
        }
        Action::Point { x, y, z } => {
            [*x, *y, *z]
                .iter()
                .all(|v| v.is_finite() && v.abs() <= 30_000_000.)
                && (-2048. ..=2048.).contains(y)
        }
        Action::Shutdown => true,
    };
    if valid {
        Ok(c)
    } else {
        Err("invalid_arguments".into())
    }
}

/// Read without ever allocating an unbounded line; an oversized line is fatal.
pub fn read_line(r: &mut impl BufRead) -> io::Result<Option<Vec<u8>>> {
    let mut out = Vec::new();
    loop {
        let buf = r.fill_buf()?;
        if buf.is_empty() {
            return if out.is_empty() {
                Ok(None)
            } else {
                Err(io::Error::other("unterminated_line"))
            };
        }
        let n = buf
            .iter()
            .position(|b| *b == b'\n')
            .map_or(buf.len(), |i| i + 1);
        if out.len() + n > MAX_LINE {
            return Err(io::Error::other("line_too_long"));
        }
        let done = buf[n - 1] == b'\n';
        out.extend_from_slice(&buf[..n]);
        r.consume(n);
        if done {
            return Ok(Some(out));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn valid_shutdown() {
        assert!(parse(br#"{"id":"s","deadline_ms":10,"op":"shutdown"}"#).is_ok());
    }
    #[test]
    fn reject_bounds() {
        for s in [
            r#"{"id":"x","deadline_ms":0,"op":"shutdown"}"#,
            r#"{"id":"x","deadline_ms":10,"op":"walk","direction":"forward","duration_ms":10}"#,
            r#"{"id":"x","deadline_ms":10,"op":"join","address":"example.com:25565","username":"Owner"}"#,
            r#"{"id":"x","deadline_ms":10,"op":"look","yaw":0,"pitch":91}"#,
        ] {
            assert!(parse(s.as_bytes()).is_err(), "{s}");
        }
    }
    #[test]
    fn strict_schema_and_all_actions() {
        for action in [
            r#""op":"join","address":"127.0.0.1:25565","username":"Owner""#,
            r#""op":"chat","text":"hello""#,
            r#""op":"walk","direction":"left","duration_ms":1"#,
            r#""op":"look","yaw":-180,"pitch":90"#,
            r#""op":"point","x":1,"y":80,"z":-1"#,
        ] {
            let line = format!(r#"{{"id":"x","deadline_ms":5000,{action}}}"#);
            assert!(parse(line.as_bytes()).is_ok(), "{line}");
        }
        for line in [
            r#"{"id":"x","deadline_ms":10,"op":"shutdown","extra":1}"#,
            r#"{"id":"x","deadline_ms":10,"op":"teleport"}"#,
            r#"{"id":"x","id":"y","deadline_ms":10,"op":"shutdown"}"#,
            r#"{"id":"x","deadline_ms":60001,"op":"shutdown"}"#,
            r#"{"id":"x","deadline_ms":10,"op":"chat","text":"bad\nchat"}"#,
        ] {
            assert!(parse(line.as_bytes()).is_err(), "{line}");
        }
    }
    #[test]
    fn bounded_reader() {
        assert!(read_line(&mut io::Cursor::new(vec![b'a'; MAX_LINE + 1])).is_err());
        assert!(read_line(&mut io::Cursor::new(b"partial")).is_err());
        assert!(read_line(&mut io::Cursor::new(b"")).unwrap().is_none());
    }
}
