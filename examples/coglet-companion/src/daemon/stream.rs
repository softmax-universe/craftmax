//! `/stream` SSE endpoint: snapshot, live events and periodic `workspace.health` frames.
use super::*;

fn workspace_health(
    api: Api,
) -> impl futures_util::Stream<Item = std::result::Result<Event, Infallible>> {
    tokio_stream::wrappers::IntervalStream::new(tokio::time::interval(Duration::from_secs(3))).then(
        move |_| {
            let api = api.clone();
            async move {
                let ready = api.submit(Command::Health).await.is_ok();
                let mut overview = api
                    .telemetry
                    .lock()
                    .ok()
                    .and_then(|t| t.overview().ok())
                    .unwrap_or(Value::Null);
                overview["status"]["runtime_ready"] = json!(ready);
                Ok::<_, Infallible>(
                    Event::default()
                        .event("workspace.health")
                        .data(overview.to_string()),
                )
            }
        },
    )
}

pub(super) async fn stream(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // Subscribe before snapshot: no live frame can be lost during snapshot delivery.
    let rx = api.events.subscribe();
    let snapshot = match api.telemetry.lock() {
        Ok(t) => t.snapshot(),
        Err(_) => return response(Err("inspection poisoned".into())),
    };
    let highwater = snapshot["sequence"].as_u64().unwrap_or(0);
    let health = workspace_health(api.clone());
    let first = futures_util::stream::once(async move {
        Ok::<_, Infallible>(
            Event::default()
                .event("snapshot")
                .data(snapshot.to_string()),
        )
    });
    let live = BroadcastStream::new(rx).filter_map(move |item| async move {
        let value = item.unwrap_or_else(|_| json!({"type":"stream.gap","data":{"resync":true}}));
        if value["sequence"]
            .as_u64()
            .is_some_and(|seq| seq <= highwater)
        {
            return None;
        }
        Some(Ok::<_, Infallible>(
            Event::default()
                .event(value["type"].as_str().unwrap_or("event"))
                .data(value.to_string()),
        ))
    });
    Sse::new(first.chain(futures_util::stream::select(live, health)))
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
        .into_response()
}
