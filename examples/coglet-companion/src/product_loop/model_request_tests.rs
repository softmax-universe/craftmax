use super::*;
use coglet_llm::{
    Admission, Gateway, Provider, Route,
    http::{Api, HttpConfig, HttpProvider},
};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    net::TcpListener,
    time::Duration,
};
#[rustfmt::skip]
#[path = "../../../../coglets/minecraft-product/tests/common/mod.rs"]
mod common;

#[test]
fn slow_json_mode_round_trip_preserves_guest_decision_contract() {
    let mut host = common::MemoryHost::default();
    let id = host.request();
    let request = serde_json::to_value(&host.models[0]).unwrap();
    let chat = structured_planner(&request).unwrap();
    assert_eq!(chat["id"], request["id"]);
    assert_eq!(chat["correlation_id"], request["correlation_id"]);
    assert_eq!(chat["capability"], "llm.chat");
    assert_eq!(
        chat["input"]["messages"][0]["content"],
        request["input"]["prompt"]
    );
    assert_eq!(
        chat["input"]["response_format"],
        json!({"type":"json_object"})
    );
    assert!(
        chat["input"]["system"]
            .as_str()
            .unwrap()
            .contains("not JSON-encoded strings")
    );
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = format!("http://{}/chat/completions", listener.local_addr().unwrap());
    let decision =
        json!({"reply":null,"action":{"skill":"come","args_json":{}},"disposition":"needs_help"})
            .to_string();
    let response = json!({"choices":[{"message":{"content":decision}}],"usage":{"prompt_tokens":10,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":5}}}).to_string();
    let server = std::thread::spawn(move || {
        let (mut socket, _) = listener.accept().unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut raw = Vec::new();
        let mut byte = [0];
        while !raw.ends_with(b"\r\n\r\n") {
            socket.read_exact(&mut byte).unwrap();
            raw.push(byte[0]);
        }
        let header = String::from_utf8(raw).unwrap();
        let size: usize = header
            .lines()
            .find_map(|line| {
                let (key, value) = line.split_once(':')?;
                key.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse().unwrap())
            })
            .unwrap();
        let mut body = vec![0; size];
        socket.read_exact(&mut body).unwrap();
        let body: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(body["response_format"], json!({"type":"json_object"}));
        assert!(
            body["messages"][0]["content"]
                .as_str()
                .unwrap()
                .contains("JSON")
        );
        write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", response.len(), response).unwrap();
    });
    let mut provider = HttpProvider::new(
        HttpConfig {
            api: Api::OpenAi,
            endpoint,
            model: "fixture".into(),
            secret_name: "fixture".into(),
            max_output_tokens: 4096,
            max_prompt_bytes: CHAT_PROMPT_BYTES,
            input_micro_per_token: 1,
            output_micro_per_token: 1,
            timeout: Duration::from_secs(5),
            chat: planner_pricing(),
        },
        |_: &str| Ok("offline-fixture".into()),
    )
    .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let ceiling = provider.required_ceiling();
    let mut gateway = Gateway::open(
        dir.path().join("model.sqlite"),
        BTreeMap::from([(
            "minecraft-planner".into(),
            Route {
                provider: "fixture".into(),
                ceiling,
            },
        )]),
    )
    .unwrap();
    let coglet = super::super::PRODUCT;
    gateway.set_budget(coglet, ceiling).unwrap();
    gateway
        .enqueue(
            Admission {
                coglet,
                llm_complete_granted: false,
                llm_chat_granted: true,
            },
            &chat,
        )
        .unwrap();
    let mut text = None;
    gateway
        .dispatch_next_checked(
            |_| Ok(()),
            |call| {
                let completion = provider.complete_scoped(call, &mut || Ok(()))?;
                text = completion.reply["output"]["text"]
                    .as_str()
                    .map(str::to_owned);
                Ok(completion)
            },
        )
        .unwrap();
    server.join().unwrap();
    host.event(
        craftmax_minecraft_product::PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":text.unwrap()}),
        &"1".repeat(32),
    )
    .unwrap();
    assert!(
        host.actions
            .iter()
            .any(|a| a.capability == "minecraft.act" && a.args["op"].as_text() == Some("mc.goto"))
    );
}

#[test]
fn escaped_maximum_prompt_fits_chat_envelope() {
    // Worst-case escaping for an already bounded legacy prompt, not just ASCII padding.
    let prompt = "\\\"".repeat(62_000);
    assert_eq!(prompt.len(), 124_000);
    let request = json!({"model":"minecraft-planner", "capability":"llm.complete", "input":{"prompt":prompt}});
    let chat = structured_planner(&request).unwrap();
    let input = chat["input"].as_object().unwrap();
    assert!(serde_json::to_vec(input).unwrap().len() > 131072);
    assert!(serde_json::to_vec(input).unwrap().len() <= CHAT_PROMPT_BYTES as usize);
    coglet_llm::chat::parse_and_resolve(
        "minecraft-product",
        input,
        CHAT_PROMPT_BYTES,
        4096,
        0,
        &mut coglet_llm::chat::NoMediaResolver,
    )
    .unwrap();
}

#[test]
fn fast_and_legacy_complete_are_unchanged() {
    for model in ["minecraft-concierge", "factory", "legacy"] {
        let request =
            json!({"model":model,"capability":"llm.complete","input":{"prompt":"fixture"}});
        assert_eq!(structured_planner(&request).unwrap(), request);
    }
    assert!(
        structured_planner(
            &json!({"model":"minecraft-planner","capability":"llm.complete","input":{}})
        )
        .is_err()
    );
}
