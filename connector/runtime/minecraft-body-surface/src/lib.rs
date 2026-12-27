//! Surface 0.2 adapter for one Minecraft helper body.
//!
//! One process binds one coglet to one body: it connects north to the runtime's
//! `SurfaceListener` and south to the Paper/Fabric JSON-RPC WebSocket. Grants,
//! admission, the durable ledger and the kill latch belong to
//! `coglet-surface-rust`; this crate is only the game backend and its transport.

mod adapter;
mod backend;
mod guard;
pub mod peer;
mod southbound;

pub use adapter::{Adapter, provision, reset};
pub use backend::GameBackend;

use coglet_surface_rust::{ContractProfile, TrustedExtensionCatalog};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const CATALOG: &[u8] = include_bytes!("../../minecraft-body.catalog.v1.json");
pub const PIN: &str = include_str!("../../minecraft-body.catalog.v1.sha256");
/// Reviewed reply vocabulary, shared with `minds/reply-filter`.
const REPLY_RULES: &str = include_str!("../../../../minds/reply-filter/rules.json");

/// Outcome evidence event. Surface action results are empty, so the adapter's
/// result travels here, ahead of the terminal `action.outcome`.
pub const RESULT_EVENT: &str = "mc.result";

pub fn catalog() -> Result<TrustedExtensionCatalog, String> {
    TrustedExtensionCatalog::from_pinned_bytes_with_profile(
        CATALOG,
        PIN.trim(),
        ContractProfile::Surface02,
    )
}

/// Supervisor-provisioned configuration. The runtime cannot change any of it.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub surface: String,
    pub coglet: String,
    pub body: String,
    /// Private 0700 directory for the ledger and kill latch.
    pub state: PathBuf,
    /// The runtime's `SurfaceListener` socket.
    pub socket: PathBuf,
    pub runtime_uid: u32,
    #[serde(default)]
    pub runtime_pid: Option<u32>,
    pub server: Server,
    pub operations: Vec<String>,
    #[serde(default)]
    pub events: Vec<String>,
    #[serde(default = "default_grant_us")]
    pub grant_us: u64,
    /// Least time between two actions; the server's rates may widen it.
    #[serde(default = "default_min_interval_ms")]
    pub min_interval_ms: u64,
}

fn default_min_interval_ms() -> u64 {
    100
}

fn default_grant_us() -> u64 {
    60_000_000
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Server {
    /// `ws+unix:///path`, loopback `ws://` or `wss://`.
    pub url: String,
    #[serde(default)]
    pub token: Option<String>,
    /// Unix sockets only: expected server UID (default: this process) and PID.
    #[serde(default)]
    pub peer_uid: Option<u32>,
    #[serde(default)]
    pub peer_pid: Option<u32>,
}
