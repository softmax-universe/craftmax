//! Real fresh enrollment/loopback custody; synthetic terminal receipts only.
//! No Paper/world-effect claim and no live model or API keys.
use craftmax_village_local_runtime::router::LocalRouter;
use serde_json::{Value, json};
fn request(r: &LocalRouter, body: &str, n: u64) -> Value {
    json!({"request":format!("{n:032x}"),"owner":r.owner(),"executor":r.executor(),
        "turn":"22".repeat(16),"call":format!("{n:032x}"),"epoch":1,
        "deadline":r.logical_time()+20_000_000,"catalog":craftmax_minecraft_surface::PIN.trim(),
        "kind":"minecraft.villager.move","body":body,"target":"demo-paper",
        "payload":{"x":0,"y":77,"z":0}})
}
fn report(v: &Value) -> Value {
    let mut out: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).into(), v[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    out["status"] = json!("succeeded");
    out["summary"] = json!("synthetic test actuator receipt");
    out
}
#[tokio::test]
async fn fresh_signed_router_is_body_bound_and_terminal() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = LocalRouter::provision(&dir.path().join("tavi"), "h_tavi", "demo-paper")
        .await
        .unwrap();
    let mut b = LocalRouter::provision(&dir.path().join("mira"), "h_mira", "demo-paper")
        .await
        .unwrap();
    assert_ne!(a.owner(), b.owner());
    assert_ne!(a.executor(), b.executor());
    assert!(
        LocalRouter::provision(&dir.path().join("tavi"), "h_tavi", "demo-paper")
            .await
            .is_err()
    );
    let req = request(&a, "h_tavi", 1);
    let mut foreign = req.clone();
    foreign["body"] = json!("h_mira");
    assert!(a.assign(&foreign).await.is_err());
    assert!(b.assign(&req).await.is_err());
    let assigned = a.assign(&req).await.unwrap();
    for k in [
        "request", "owner", "executor", "body", "target", "catalog", "payload",
    ] {
        assert_eq!(assigned[k], req[k], "{k}");
    }
    assert!(a.assign(&req).await.is_err());
    let mut wrong = report(&assigned);
    wrong["executor"] = json!(b.executor());
    assert!(a.complete(&wrong).await.is_err());
    a.complete(&report(&assigned)).await.unwrap();
    assert!(a.complete(&report(&assigned)).await.is_err());
    // A separate signed installation can progress independently.
    let br = request(&b, "h_mira", 2);
    let ba = b.assign(&br).await.unwrap();
    b.complete(&report(&ba)).await.unwrap();
    a.close().await.unwrap();
    b.close().await.unwrap();
    assert!(a.assign(&request(&a, "h_tavi", 3)).await.is_err());
}
#[tokio::test]
async fn shutdown_retains_unknown_assignment_and_revokes_both_links() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("router");
    let mut r = LocalRouter::provision(&path, "h_ada", "demo-paper")
        .await
        .unwrap();
    let a = r.assign(&request(&r, "h_ada", 4)).await.unwrap();
    r.fence();
    assert!(r.complete(&report(&a)).await.is_err());
    assert!(r.assign(&request(&r, "h_ada", 5)).await.is_err());
    r.close().await.unwrap();
    // The internal unit suite additionally bypasses the public current() guard
    // to exercise the actual revoked native admission/assignment links.
    assert!(
        LocalRouter::provision(&path, "h_ada", "demo-paper")
            .await
            .is_err()
    );
}
