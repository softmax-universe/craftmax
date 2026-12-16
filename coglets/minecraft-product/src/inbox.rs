use super::*;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Message {
    index: u64,
    id: String,
    sender: String,
    event: Event,
}

fn native<H: Host>(
    ctx: &mut Context<'_, H>,
    state: &mut State,
    wake: &Event,
) -> Result<(), HostError> {
    if wake.source != ID {
        return Err(HostError::PermissionDenied);
    }
    let wake_payload = serde_json::to_value(&wake.payload).map_err(|_| bad())?;
    let index = wake_payload["index"].as_u64().ok_or_else(bad)?;
    let raw = ctx.read_file("/data/inbox.jsonl")?.ok_or_else(bad)?;
    let lines = std::str::from_utf8(&raw).map_err(|_| bad())?;
    if !lines.ends_with('\n') {
        return Err(bad());
    }
    let line = lines
        .split_terminator('\n')
        .nth(usize::try_from(index).map_err(|_| bad())?)
        .ok_or_else(bad)?;
    let message: Message = serde_json::from_str(line).map_err(|_| bad())?;
    let mut event = message.event;
    if message.index != index
        || message.id != text(wake, "id")?
        || event.correlation_id != wake.correlation_id
    {
        return Err(bad());
    }
    let source = match event.kind.as_str() {
        "llm.reply" => PLANNER,
        "action.outcome" => BODY,
        _ => return Err(bad()),
    };
    if message.sender != source || event.source != source {
        return Err(HostError::PermissionDenied);
    }
    if index < state.inbox_cursor {
        return Ok(());
    }
    if index != state.inbox_cursor {
        return Err(HostError::Conflict);
    }
    let payload = serde_json::to_value(&event.payload).map_err(|_| bad())?;
    let mapped = if source == PLANNER {
        let request = payload["request_id"].as_str().ok_or_else(bad)?;
        if let Some(job) = &state.active {
            if job.correlation != event.correlation_id || job.model.as_deref() != Some(request) {
                return Err(bad());
            }
        }
        event.kind = "model.result".into();
        match payload["status"].as_str() {
            Some("succeeded") => json!({"request_id":request,
                "decision_json":payload["output"]["text"].as_str().ok_or_else(bad)?}),
            Some("failed") if payload["error"].is_object() => json!({"request_id":request,
                "error":payload["error"].to_string(),"retryable":payload["error"]["retryable"] == true}),
            _ => return Err(bad()),
        }
    } else {
        let action = payload["id"].as_str().ok_or_else(bad)?;
        if payload["correlation_id"].as_str() != Some(event.correlation_id.as_str()) {
            return Err(bad());
        }
        if let Some(job) = &state.active {
            if job.correlation != event.correlation_id
                || job.flight.as_ref().map(|flight| flight.id.as_str()) != Some(action)
            {
                return Err(bad());
            }
        }
        let receipt = match payload["status"].as_str() {
            Some("succeeded") if payload["result"].is_object() => &payload["result"],
            Some("failed" | "cancelled" | "expired") if payload["error"].is_object() => &payload,
            _ => return Err(bad()),
        };
        event.kind = "body.receipt".into();
        json!({"action_id":action,"outcome_json":receipt.to_string()})
    };
    event.payload = serde_json::from_value(mapped).map_err(|_| bad())?;
    apply_event(ctx, state, &event)?;
    state.inbox_cursor = index.checked_add(1).ok_or_else(bad)?;
    Ok(())
}

#[coglet]
pub fn wake<H: Host>(ctx: &mut Context<'_, H>, events: &[Event]) -> Result<(), HostError> {
    let mut state: State = match ctx.read_file(STATE)? {
        Some(raw) if raw.len() <= 196608 => serde_json::from_slice(&raw).map_err(|_| bad())?,
        Some(_) => return Err(HostError::ResourceExhausted),
        None => State::default(),
    };
    if let Some(job) = &mut state.active {
        if job.active_request.is_empty() {
            job.active_request = job.intent.clone();
        }
        if state.goal.is_none() {
            state.goal = Some(job.active_request.clone());
            state.goal_snapshot = job.command_owner_snapshot.clone();
        }
        if state.goal_receipts.is_empty() {
            state.goal_receipts = job.receipts.clone();
        }
    }
    for event in events {
        if event.kind == "runtime.inbox" {
            native(ctx, &mut state, event)?;
        } else {
            apply(ctx, &mut state, event)?;
        }
    }
    if state.active.is_some() {
        state.goal_receipts.clear();
    }
    let bytes = serde_json::to_vec(&state).map_err(|_| bad())?;
    if bytes.len() > 196608 {
        return Err(HostError::ResourceExhausted);
    }
    ctx.write_file(STATE, &bytes)
}
