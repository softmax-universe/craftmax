use super::*;
static NATIVE: Mutex<()> = Mutex::new(());
#[test]
fn real_wasm_guest_orders_dig_then_place_after_successful_outcome() {
    let _guard = NATIVE.lock().unwrap();
    exercise(true);
}
#[test]
fn real_wasm_guest_does_not_place_after_failed_dig() {
    let _guard = NATIVE.lock().unwrap();
    exercise(false);
}
fn send(
    session: &mut SurfaceSession,
    service: &Arc<Mutex<RuntimeService>>,
    kind: &str,
    body: Value,
) {
    let raw = cbor(&json!({"type":kind,"body":body})).unwrap();
    assert_eq!(session.send(&raw, sample(service).unwrap()), 0, "{kind}");
}
fn pump(session: &mut SurfaceSession, service: &Arc<Mutex<RuntimeService>>) -> Vec<Value> {
    session.pump_dispatch(sample(service).unwrap()).unwrap();
    std::iter::from_fn(|| session.pop())
        .map(|r| decode(&r).unwrap())
        .collect()
}
fn outcome(id: &str, code: &str) -> Value {
    json!({"id":id,"correlation_id":id,"status":"succeeded","result":{"id":"endpoint-receipt","source":"adapter","result":{"status":"done","code":code,"note":"","evidence":{"changed":[],"held":null}}}})
}
fn exercise(success: bool) {
    let tmp = tempfile::tempdir().unwrap();
    let service = open(&tmp.path().join("runtime.wal")).unwrap();
    let mut session = SurfaceSession::with_service(
        SurfaceBinding::new(S.into(), vec![C.into()]).unwrap(),
        service.clone(),
    )
    .unwrap();
    send(
        &mut session,
        &service,
        "hello",
        json!({"surface":S,"offer":{"versions":["0.1"]},"clock":1000000,"correlation_id":"1".repeat(32)}),
    );
    let hello = decode(&session.pop().unwrap()).unwrap();
    assert_eq!(hello["body"]["selection"]["version"], "0.1");
    send(
        &mut session,
        &service,
        "capabilities",
        json!({"revision":1,"clock":1000100,"correlation_id":"2".repeat(32),"entries":[{"name":"mc.control","events":[],"reads":[],"actions":["mc.dig","mc.place"],"exclusive":[],"schemas":{"mc.dig":uri("mc.dig"),"mc.place":uri("mc.place")}}]}),
    );
    send(
        &mut session,
        &service,
        "grants",
        json!({"epoch":1,"correlation_id":"3".repeat(32),"entries":[{"coglet":C,"operations":["mc.dig","mc.place"],"resources":[],"expires":60000000}]}),
    );
    let first = pump(&mut session, &service);
    let digs: Vec<_> = first.iter().filter(|m| m["type"] == "act").collect();
    assert_eq!(
        digs.len(),
        1,
        "{first:?}; records={:?}",
        service.lock().unwrap().records()
    );
    assert_eq!(digs[0]["body"]["action"]["capability"], "mc.dig");
    let a = "a".repeat(32);
    let b = "b".repeat(32);
    send(
        &mut session,
        &service,
        "accept",
        json!({"id":a,"correlation_id":a,"accepted":true}),
    );
    assert!(
        pump(&mut session, &service)
            .iter()
            .all(|m| m["type"] != "act"),
        "accept is not outcome"
    );
    if !success {
        send(
            &mut session,
            &service,
            "event",
            json!({"source":S,"kind":"action.outcome","seq":1,"logical_time":1000200,"correlation_id":a,"payload":{"id":a,"correlation_id":a,"status":"failed","error":{"code":"unavailable","message":"actual endpoint refused","retryable":false}}}),
        );
        assert!(
            pump(&mut session, &service)
                .iter()
                .all(|m| m["type"] != "act")
        );
        let locked = service.lock().unwrap();
        let records = locked.records();
        assert_eq!(records.len(), 2);
        assert_eq!(records[1]["status"], "committed");
        assert!(records[1]["actions"].as_array().unwrap().is_empty());
        assert!(records[1]["usage"]["compute"].as_u64().unwrap() > 0);
        return;
    }
    send(
        &mut session,
        &service,
        "event",
        json!({"source":S,"kind":"action.outcome","seq":1,"logical_time":1000200,"correlation_id":a,"payload":outcome(&a,"broken")}),
    );
    let second = pump(&mut session, &service);
    let places: Vec<_> = second.iter().filter(|m| m["type"] == "act").collect();
    assert_eq!(places.len(),1,"{second:?}; records={}",json!(service.lock().unwrap().records().iter().map(|r|json!({"events":r["events"],"status":r["status"],"calls":r["calls"],"actions":r["actions"],"failure":r["failure"]})).collect::<Vec<_>>()));
    assert_eq!(places[0]["body"]["action"]["capability"], "mc.place");
    send(
        &mut session,
        &service,
        "accept",
        json!({"id":b,"correlation_id":b,"accepted":true}),
    );
    send(
        &mut session,
        &service,
        "event",
        json!({"source":S,"kind":"action.outcome","seq":2,"logical_time":1000300,"correlation_id":b,"payload":outcome(&b,"placed")}),
    );
    assert!(
        pump(&mut session, &service)
            .iter()
            .all(|m| m["type"] != "act")
    );
    let locked = service.lock().unwrap();
    let records = locked.records();
    assert_eq!(records.len(), 3, "{records:?}");
    for record in records {
        assert_eq!(record["status"], "committed");
        assert!(record["usage"]["compute"].as_u64().unwrap() > 0);
        assert_eq!(record["engine"]["build"], coglet_engine_wamr::BUILD);
    }
    assert_eq!(records[0]["actions"][0]["capability"], "mc.dig");
    assert_eq!(records[1]["events"][0]["kind"], "runtime.inbox");
    assert!(records[1]["input_files"]["/data/inbox.jsonl"].is_string());
    assert_eq!(records[1]["actions"][0]["capability"], "mc.place");
    assert!(records[2]["actions"].as_array().unwrap().is_empty());
}
