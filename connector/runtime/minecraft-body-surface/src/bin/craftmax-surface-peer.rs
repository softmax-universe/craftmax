//! Verification-only Surface 0.2 runtime peer: JSON lines in and out. It is a
//! separate binary so that production images need not carry it.

use craftmax_minecraft_body_surface::peer;
use std::path::Path;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match &args[..] {
        [socket] => peer::relay(Path::new(socket)),
        _ => Err("usage: craftmax-surface-peer SOCKET".into()),
    };
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
