use super::*;
use std::{
    future::Future,
    task::{Context as TaskContext, Poll, Waker},
};
fn request(r: &LocalRouter, n: u64) -> Value {
    json!({"request":format!("{n:032x}"),"owner":r.owner(),"executor":r.executor(),
        "turn":"22".repeat(16),"call":format!("{n:032x}"),"epoch":1,"deadline":r.logical_time()+30_000_000,
        "catalog":craftmax_minecraft_surface::PIN.trim(),"kind":"minecraft.villager.move",
        "body":"h_test","target":"demo-paper","payload":{"x":0,"y":78,"z":1}})
}
#[tokio::test]
async fn both_owned_endpoint_socket_sets_are_strictly_loopback() {
    let temp = tempfile::tempdir().unwrap();
    let mut r = LocalRouter::provision(&temp.path().join("router"), "h_test", "demo-paper")
        .await
        .unwrap();
    for endpoint in [&r.origin_endpoint, &r.executor_endpoint] {
        let sockets = endpoint.bound_sockets();
        assert!(!sockets.is_empty());
        assert!(
            sockets.iter().all(|s| s.ip().is_loopback()),
            "non-loopback socket: {sockets:?}"
        );
    }
    r.close().await.unwrap();
}

#[tokio::test]
async fn cancelled_assign_future_fences_uncertain_delivery_and_revokes_native_links() {
    let temp = tempfile::tempdir().unwrap();
    let mut r = LocalRouter::provision(&temp.path().join("router"), "h_test", "demo-paper")
        .await
        .unwrap();
    for task in &r.tasks {
        task.abort();
    }
    let req = request(&r, 1);
    let mut delivery = Box::pin(r.assign(&req));
    assert!(matches!(
        delivery
            .as_mut()
            .poll(&mut TaskContext::from_waker(Waker::noop())),
        Poll::Pending
    ));
    drop(delivery);
    assert!(!r.current());
    assert_eq!(r.pending.len(), 1);
    r.close().await.unwrap();
    r.close().await.unwrap();
    // Bypass the wrapper's current() predicate deliberately: the native revoked
    // link must deny both origin admission and executor release independently.
    assert!(
        r.origin
            .store
            .lock()
            .unwrap()
            .work_router_admit_request(&r.origin.consumer, &request(&r, 2), &r.clock())
            .is_err()
    );
    assert!(
        craftmax_minecraft_surface::assign(
            &mut r.executor.store.lock().unwrap(),
            &r.executor.consumer,
            req["request"].as_str().unwrap(),
            true,
            || r.clock()
        )
        .is_err()
    );
}
#[tokio::test]
async fn cancelled_report_future_cannot_resume_or_disclose_a_terminal() {
    let temp = tempfile::tempdir().unwrap();
    let mut r = LocalRouter::provision(&temp.path().join("router"), "h_test", "demo-paper")
        .await
        .unwrap();
    let req = request(&r, 3);
    let assigned = r.assign(&req).await.unwrap();
    for task in &r.tasks {
        task.abort();
    }
    let mut report: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).into(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    report["status"] = json!("succeeded");
    report["summary"] = json!("synthetic unit test only");
    let mut delivery = Box::pin(r.complete(&report));
    assert!(matches!(
        delivery
            .as_mut()
            .poll(&mut TaskContext::from_waker(Waker::noop())),
        Poll::Pending
    ));
    drop(delivery);
    assert!(!r.current());
    assert_eq!(r.pending.len(), 1);
    assert!(r.complete(&report).await.is_err());
    r.close().await.unwrap();
    assert!(
        craftmax_minecraft_surface::assign(
            &mut r.executor.store.lock().unwrap(),
            &r.executor.consumer,
            req["request"].as_str().unwrap(),
            true,
            || r.clock()
        )
        .is_err()
    );
}
