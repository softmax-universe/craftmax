//! Trusted-local Minecraft WorkRouter binding. No guest-supplied Witnesses or pins.
use coglet_hub::{
    Error, Store,
    memory_boundary::Witness,
    work_router::{WorkCatalogBinding, WorkClock, WorkLink},
};
use serde_json::Value;
use sha2::{Digest, Sha256};

pub const CATALOG: &[u8] = include_bytes!("../../minecraft.catalog.v1.json");
pub const PIN: &str = include_str!("../../minecraft.catalog.v1.sha256");
pub const HELPER_CATALOG: &[u8] =
    include_bytes!("../../../../coglets/minecraft-helper/helper.catalog.v1.json");
pub const HELPER_PIN: &str =
    include_str!("../../../../coglets/minecraft-helper/helper.catalog.v1.sha256");

/// Helper command links (Face -> helper guest) and actuator links (helper guest
/// -> one body surface) are separate immutable links with independent grants.
/// `commands` is trusted provisioning, never selected by received work.
pub fn register_helper(
    store: &mut Store,
    link: &WorkLink,
    registrar: &Witness,
    consumer: &Witness,
    body: &str,
    target: &str,
    commands: bool,
    now: &WorkClock,
) -> Result<(), Error> {
    if hex::encode(Sha256::digest(HELPER_CATALOG)) != HELPER_PIN.trim() || !body.starts_with("h_") {
        return Err(Error::Denied);
    }
    let kinds = if commands {
        vec!["minecraft.helper.command".into()]
    } else {
        vec![
            "minecraft.helper.act".into(),
            "minecraft.helper.query".into(),
        ]
    };
    store.work_catalog_register(
        link,
        registrar,
        consumer,
        HELPER_CATALOG,
        &WorkCatalogBinding {
            pin: HELPER_PIN.trim().into(),
            kinds,
            body: body.into(),
            target: target.into(),
        },
        now,
    )
}

pub fn helper_runtime_catalog() -> Result<coglet_runtime::TrustedExtensionCatalog, Error> {
    coglet_runtime::TrustedExtensionCatalog::from_pinned_bytes(HELPER_CATALOG, HELPER_PIN.trim())
        .map_err(|_| Error::Invalid)
}

pub const KINDS: [&str; 6] = [
    "minecraft.helper.act",
    "minecraft.helper.query",
    "minecraft.villager.move",
    "minecraft.villager.look",
    "minecraft.villager.say",
    "minecraft.villager.say_local",
];

/// Install this at trusted runtime construction, separately from per-operation
/// runtime grants. Neither peer catalog advertisement nor guest bytes select it.
pub fn runtime_catalog() -> Result<coglet_runtime::TrustedExtensionCatalog, Error> {
    coglet_runtime::TrustedExtensionCatalog::from_pinned_bytes(CATALOG, PIN.trim())
        .map_err(|_| Error::Invalid)
}

/// Provision independently at both routers, from enrolled host Authority.
/// The WorkLink binds the original owner/executor; scope cannot be selected by work.
pub fn register(
    store: &mut Store,
    link: &WorkLink,
    registrar: &Witness,
    consumer: &Witness,
    body: &str,
    target: &str,
    villager: bool,
    now: &WorkClock,
) -> Result<(), Error> {
    if hex::encode(Sha256::digest(CATALOG)) != PIN.trim() || !body.starts_with("h_") {
        return Err(Error::Denied);
    }
    let kinds = if villager { &KINDS[2..] } else { &KINDS[..2] };
    let binding = WorkCatalogBinding {
        pin: PIN.trim().into(),
        kinds: kinds.iter().map(|s| (*s).into()).collect(),
        body: body.into(),
        target: target.into(),
    };
    store.work_catalog_register(link, registrar, consumer, CATALOG, &binding, now)
}

/// Host calls this only for a request in its authenticated peering inbox.
/// The native Store performs at-most-once release, current exact-link Authority,
/// deadline, cancellation and retained consumer checks before returning bytes.
pub fn assign(
    store: &mut Store,
    consumer: &Witness,
    request: &str,
    authority_current: bool,
    clock: impl FnMut() -> WorkClock,
) -> Result<Value, Error> {
    store.work_router_assign_for_sampled(consumer, request, authority_current, clock)
}

/// Preserve the original tuple. Reports are durably terminal before disclosure.
/// An actuator transport failure must never be reported as succeeded.
pub fn complete(
    store: &mut Store,
    consumer: &Witness,
    report: &Value,
    now: &WorkClock,
) -> Result<String, Error> {
    store.work_router_complete(consumer, report, now)
}

/// Joined native custody path. `actuator` is the host's per-body effect bridge,
/// not guest code, and must enforce current session/deadline at its last hop.
/// No Store writer is held while external effects run. Failure/termination after
/// assignment leaves unknown effect in the existing native ledger, never replay.
pub async fn execute<F, Fut>(
    store: &std::sync::Arc<std::sync::Mutex<Store>>,
    consumer: &Witness,
    request: &str,
    authority_current: bool,
    mut clock: impl FnMut() -> WorkClock,
    actuator: F,
) -> Result<Value, Error>
where
    F: FnOnce(Value) -> Fut,
    Fut: std::future::Future<Output = Result<Value, Error>>,
{
    let assigned = assign(
        &mut *store.lock().map_err(|_| Error::Unavailable)?,
        consumer,
        request,
        authority_current,
        &mut clock,
    )?;
    let report = actuator(assigned.clone()).await?;
    for field in [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ] {
        if report.get(field) != assigned.get(field) {
            return Err(Error::Denied);
        }
    }
    complete(
        &mut *store.lock().map_err(|_| Error::Unavailable)?,
        consumer,
        &report,
        &clock(),
    )?;
    Ok(report)
}
