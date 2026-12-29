//! Offline address selection and session-boundary regressions.
use super::*;
use std::net::TcpListener;

#[test]
fn hello_ping_and_unsolicited_pong_keep_one_session() {
    let accepting = listener();
    let second = listener();
    let candidates = vec![
        accepting.local_addr().unwrap(),
        second.local_addr().unwrap(),
    ];
    let server = std::thread::spawn(move || {
        let (stream, _) = accepting.accept().unwrap();
        stream.set_read_timeout(Some(HANDSHAKE)).unwrap();
        let mut ws = tungstenite::accept(stream).unwrap();
        let request: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(request["method"], "hello");
        ws.send(Message::Ping(b"hello-probe".to_vec().into()))
            .unwrap();
        assert_eq!(
            ws.read().unwrap(),
            Message::Pong(b"hello-probe".to_vec().into())
        );
        ws.send(Message::Pong(b"unsolicited".to_vec().into()))
            .unwrap();
        ws.send(Message::text(
            json!({"id":"hello","result":{"version":"0.1"}}).to_string(),
        ))
        .unwrap();
        assert!(matches!(ws.read().unwrap(), Message::Close(_)));
        accepting.set_nonblocking(true).unwrap();
        assert_eq!(
            accepting.accept().unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
    });
    let (mut socket, timeout) =
        open_network_resolved("ws://localhost/", |_, _| Ok(candidates)).unwrap();
    let reply = hello(
        &mut socket,
        &json!({}),
        &timeout,
        Instant::now() + HANDSHAKE,
    )
    .unwrap();
    assert_eq!(reply["result"]["version"], "0.1");
    socket.close(None).unwrap();
    server.join().unwrap();
    second.set_nonblocking(true).unwrap();
    assert_eq!(
        second.accept().unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
}

#[test]
fn hello_control_frames_do_not_renew_deadline() {
    for ping in [false, true] {
        let accepting = listener();
        let address = accepting.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (stream, _) = accepting.accept().unwrap();
            stream.set_read_timeout(Some(HANDSHAKE)).unwrap();
            let mut ws = tungstenite::accept(stream).unwrap();
            assert!(matches!(ws.read().unwrap(), Message::Text(_)));
            // Keep offering control frames longer than the client's total budget.
            let until = Instant::now() + Duration::from_millis(1000);
            while Instant::now() < until {
                let payload = b"budget".to_vec().into();
                let frame = if ping {
                    Message::Ping(payload)
                } else {
                    Message::Pong(payload)
                };
                if ws.send(frame).is_err() {
                    break;
                }
                if ping && ws.read().is_err() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        });
        let (mut socket, timeout) =
            open_network_resolved("ws://localhost/", |_, _| Ok(vec![address])).unwrap();
        let start = Instant::now();
        assert!(
            hello(
                &mut socket,
                &json!({}),
                &timeout,
                start + Duration::from_millis(300)
            )
            .is_err()
        );
        assert!(start.elapsed() >= Duration::from_millis(250));
        assert!(start.elapsed() < Duration::from_millis(800));
        drop(socket);
        server.join().unwrap();
    }
}

#[test]
fn hello_deadline_bounds_incomplete_and_fragmented_text() {
    for fragmented in [false, true] {
        let accepting = listener();
        let address = accepting.local_addr().unwrap();
        let (finished, completion) = channel();
        let server = std::thread::spawn(move || {
            let (stream, _) = accepting.accept().unwrap();
            stream.set_read_timeout(Some(HANDSHAKE)).unwrap();
            let mut ws = tungstenite::accept(stream).unwrap();
            assert!(matches!(ws.read().unwrap(), Message::Text(_)));
            // Raw server frames: either one incomplete text payload or a
            // never-finalized text message. Each write is well inside the
            // socket timeout, but the whole message exceeds the hello budget.
            let stream = ws.get_mut();
            if fragmented {
                stream.write_all(&[0x01, 1, b' ']).unwrap();
            } else {
                stream.write_all(&[0x81, 126, 0x27, 0x10]).unwrap();
            }
            let until = Instant::now() + HANDSHAKE * 2;
            let mut writes = 0;
            while Instant::now() < until {
                let bytes: &[u8] = if fragmented { &[0x00, 1, b' '] } else { b" " };
                if stream.write_all(bytes).is_err() {
                    break;
                }
                writes += 1;
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = finished.send(writes);
        });
        let (mut socket, timeout) =
            open_network_resolved("ws://localhost/", |_, _| Ok(vec![address])).unwrap();
        let start = Instant::now();
        assert!(hello(&mut socket, &json!({}), &timeout, start + HANDSHAKE).is_err());
        let elapsed = start.elapsed();
        assert!(elapsed >= HANDSHAKE - Duration::from_millis(100));
        assert!(
            elapsed < HANDSHAKE + Duration::from_millis(700),
            "{elapsed:?}"
        );
        // The client must return while the peer is still offering bytes, not
        // merely reject a response after the sender finishes or closes.
        assert!(matches!(
            completion.try_recv(),
            Err(std::sync::mpsc::TryRecvError::Empty)
        ));
        drop(socket);
        drop(timeout);
        assert!(completion.recv_timeout(HANDSHAKE).unwrap() > 5);
        server.join().unwrap();
    }
}

#[test]
fn hello_failures_close_without_actions_or_redial() {
    for frame in [
        Message::Close(None),
        Message::text("not JSON"),
        Message::Binary(vec![1, 2].into()),
        Message::text(json!({"id":"wrong","result":{"version":"0.1"}}).to_string()),
        Message::text(
            json!({"id":"hello","error":{"data":{"code":"unauthenticated"}}}).to_string(),
        ),
    ] {
        let accepting = listener();
        let address = accepting.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (stream, _) = accepting.accept().unwrap();
            stream.set_read_timeout(Some(HANDSHAKE)).unwrap();
            let mut ws = tungstenite::accept(stream).unwrap();
            let request: Value =
                serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
            assert_eq!(request["method"], "hello");
            ws.send(frame).unwrap();
            // EOF/reset or Close is acceptable; another request/action is not.
            assert!(!matches!(
                ws.read(),
                Ok(Message::Text(_) | Message::Binary(_))
            ));
            accepting.set_nonblocking(true).unwrap();
            assert_eq!(
                accepting.accept().unwrap_err().kind(),
                io::ErrorKind::WouldBlock
            );
        });
        let config = Server {
            url: format!("ws://{address}/"),
            token: Some("offline-fixture".into()),
            peer_uid: None,
            peer_pid: None,
        };
        let backend = Arc::new(GameBackend::new("fixture", Vec::<String>::new()));
        assert!(Southbound::connect(&config, backend).is_err());
        server.join().unwrap();
    }
}

#[test]
fn extension_retry_services_control_frames_on_same_socket() {
    let accepting = listener();
    let address = accepting.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        let (stream, _) = accepting.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut ws = tungstenite::accept(stream).unwrap();
        for retry in [false, true] {
            let request: Value =
                serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
            assert_eq!(request["method"], "hello");
            assert_eq!(request["params"].get("extensions").is_none(), retry);
            ws.send(Message::Ping(vec![42].into())).unwrap();
            assert_eq!(ws.read().unwrap(), Message::Pong(vec![42].into()));
            let reply = if retry {
                json!({"id":"hello","result":{"version":"0.1"}})
            } else {
                json!({"id":"hello","error":{"data":{"code":"bad_args"}}})
            };
            ws.send(Message::text(reply.to_string())).unwrap();
        }
        assert!(matches!(ws.read().unwrap(), Message::Close(_)));
        accepting.set_nonblocking(true).unwrap();
        assert_eq!(
            accepting.accept().unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
    });
    let config = Server {
        url: format!("ws://{address}/"),
        token: Some("offline-fixture".into()),
        peer_uid: None,
        peer_pid: None,
    };
    let backend = Arc::new(GameBackend::new("fixture", Vec::<String>::new()));
    drop(Southbound::connect(&config, backend).unwrap());
    server.join().unwrap();
}

fn listener() -> TcpListener {
    TcpListener::bind("127.0.0.1:0").unwrap()
}

fn session_after_candidates(refused_first: bool) {
    let accepting = listener();
    let address = accepting.local_addr().unwrap();
    // Keep the port reserved without listening: connects reliably refuse on Linux.
    let refused = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let refused_address = refused.local_addr().unwrap();
    let candidates = if refused_first {
        vec![refused_address, address]
    } else {
        vec![address, refused_address]
    };
    let server = std::thread::spawn(move || {
        let (stream, _) = accepting.accept().unwrap();
        stream.set_read_timeout(Some(HANDSHAKE)).unwrap();
        let mut socket = tungstenite::accept_hdr(
            stream,
            |request: &tungstenite::handshake::server::Request, response| {
                assert_eq!(request.headers()["host"], "localhost:12345");
                assert_eq!(request.uri().path(), "/adapter");
                Ok(response)
            },
        )
        .unwrap();
        let request: Value =
            serde_json::from_str(socket.read().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(request["method"], "hello");
        socket
            .send(Message::text(
                json!({"id":"hello", "result":{"version":"0.1"}}).to_string(),
            ))
            .unwrap();
        // The only subsequent frame is closure, never a second hello/action.
        assert!(matches!(socket.read().unwrap(), Message::Close(_)));
        accepting.set_nonblocking(true).unwrap();
        assert_eq!(
            accepting.accept().unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
    });
    let (mut socket, timeout) =
        open_network_resolved("ws://localhost:12345/adapter", |host, port| {
            assert_eq!((host, port), ("localhost", 12345));
            Ok(candidates)
        })
        .unwrap();
    assert_eq!(
        hello(
            &mut socket,
            &json!({"version":"0.1", "token":"offline-fixture"}),
            &timeout,
            Instant::now() + HANDSHAKE,
        )
        .unwrap()["result"]["version"],
        "0.1"
    );
    socket.close(None).unwrap();
    server.join().unwrap();
}

#[test]
fn refused_first_address_falls_back_to_one_websocket_hello() {
    session_after_candidates(true);
}

#[test]
fn first_address_success_opens_one_websocket_hello() {
    session_after_candidates(false);
}

#[test]
fn exhausted_and_empty_candidates_fail() {
    let reserved = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let address = reserved.local_addr().unwrap();
    let error = connect_candidates(
        [address, address],
        Instant::now() + HANDSHAKE,
        TcpStream::connect_timeout,
    )
    .unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::ConnectionRefused);
    let error =
        connect_candidates([], Instant::now() + HANDSHAKE, TcpStream::connect_timeout).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::NotFound);
}

#[test]
fn candidates_share_one_deadline() {
    let address: SocketAddr = "127.0.0.1:1".parse().unwrap();
    let start = Instant::now();
    let total = Duration::from_millis(600);
    let mut budgets = Vec::new();
    let error = connect_candidates([address; 3], start + total, |_, share| -> io::Result<()> {
        budgets.push(share);
        // Model a connect that uses its entire timeout, without depending on
        // routing/firewalls to produce a blackholed address.
        std::thread::sleep(share);
        Err(io::Error::new(io::ErrorKind::TimedOut, "fixture timeout"))
    })
    .unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::TimedOut);
    assert_eq!(budgets.len(), 3);
    assert!(budgets[0] <= total / 3);
    assert!(budgets.iter().sum::<Duration>() <= total);
    assert!(start.elapsed() < Duration::from_secs(2));
}

#[test]
fn silent_first_address_leaves_time_for_the_second() {
    let first: SocketAddr = "127.0.0.1:1".parse().unwrap();
    let second: SocketAddr = "127.0.0.1:2".parse().unwrap();
    let reached = connect_candidates(
        [first, second],
        Instant::now() + Duration::from_millis(600),
        |address, share| {
            if *address == first {
                std::thread::sleep(share);
                return Err(io::Error::new(io::ErrorKind::TimedOut, "no answer"));
            }
            Ok(*address)
        },
    )
    .unwrap();
    assert_eq!(reached, second);
}

#[test]
fn expired_deadline_does_not_dial() {
    let error = connect_candidates(
        ["127.0.0.1:1".parse().unwrap()],
        Instant::now(),
        |_, _| -> io::Result<()> { panic!("expired connection budget must not dial") },
    )
    .unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::TimedOut);
}

#[test]
fn websocket_failure_does_not_try_next_address() {
    let first = listener();
    let second = listener();
    let candidates = vec![first.local_addr().unwrap(), second.local_addr().unwrap()];
    let server = std::thread::spawn(move || {
        let (mut stream, _) = first.accept().unwrap();
        stream
            .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
            .unwrap();
    });
    assert!(open_network_resolved("ws://localhost/", |_, _| Ok(candidates)).is_err());
    server.join().unwrap();
    second.set_nonblocking(true).unwrap();
    assert_eq!(
        second.accept().unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
}
