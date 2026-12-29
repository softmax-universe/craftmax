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

const SHORT: Duration = Duration::from_millis(200);
const LIMIT: Duration = Duration::from_secs(2);

// Run even the client (including its joining destructor) behind a timeout.
fn post_hello(
    peer: impl FnOnce(WebSocket<TcpStream>) + Send + 'static,
    client: impl FnOnce(Server, Arc<GameBackend>) + Send + 'static,
) {
    post_upgrade(|stream| tungstenite::accept(stream).unwrap(), peer, client);
}

fn post_upgrade(
    accept: impl FnOnce(TcpStream) -> WebSocket<TcpStream> + Send + 'static,
    peer: impl FnOnce(WebSocket<TcpStream>) + Send + 'static,
    client: impl FnOnce(Server, Arc<GameBackend>) + Send + 'static,
) {
    let listener = listener();
    let config = Server {
        url: format!("ws://{}/", listener.local_addr().unwrap()),
        token: Some("fixture".into()),
        peer_uid: None,
        peer_pid: None,
    };
    let (done, rx) = channel();
    let sent = done.clone();
    std::thread::spawn(move || {
        let stream = listener.accept().unwrap().0;
        stream.set_nodelay(true).unwrap();
        stream.set_read_timeout(Some(LIMIT)).unwrap();
        stream.set_write_timeout(Some(LIMIT)).unwrap();
        let mut ws = accept(stream);
        let request: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(request["method"], "hello");
        ws.send(Message::text(
            r#"{"id":"hello","result":{"version":"0.1"}}"#,
        ))
        .unwrap();
        peer(ws);
        sent.send(()).unwrap();
    });
    std::thread::spawn(move || {
        client(
            config,
            Arc::new(GameBackend::new("fixture", Vec::<String>::new())),
        );
        done.send(()).unwrap();
    });
    rx.recv_timeout(LIMIT).unwrap();
    rx.recv_timeout(LIMIT).unwrap();
}

fn appeared() -> String {
    json!({"method":"body.appeared","params":{"seq":1,"at":1,"body":"fixture","data":{"capabilities":{"ops":[]}}}}).to_string()
}

fn trickle(stream: &mut TcpStream, bytes: &[u8]) {
    let start = Instant::now();
    while start.elapsed() < LIMIT {
        if stream.write_all(bytes).is_err() {
            assert!(start.elapsed() >= SHORT / 2);
            return;
        }
        std::thread::sleep(POLL / 5);
    }
    panic!("connection survived unfinished message");
}

#[test]
fn unfinished_appearance_expires() {
    post_hello(
        |mut ws| {
            ws.get_mut().write_all(&[0x81, 126, 0xff, 0xff]).unwrap();
            trickle(ws.get_mut(), b" ");
        },
        |config, backend| {
            let error = Southbound::connect_with_budget(&config, backend.clone(), SHORT)
                .err()
                .unwrap();
            assert!(error.contains("message deadline"), "{error}");
            assert!(backend.is_lost());
        },
    );
}

#[test]
fn unfinished_continuations_with_pongs_lose_established_route() {
    post_hello(
        |mut ws| {
            ws.send(Message::text(appeared())).unwrap();
            ws.get_mut().write_all(&[1, 1, b'{']).unwrap();
            trickle(ws.get_mut(), &[0, 1, b' ', 0x8a, 0]);
        },
        |config, backend| {
            let link = Southbound::connect_with_budget(&config, backend.clone(), SHORT).unwrap();
            assert!(backend.has_route());
            let start = Instant::now();
            while !backend.is_lost() && start.elapsed() < LIMIT / 2 {
                std::thread::sleep(POLL);
            }
            assert!(backend.is_lost() && !backend.has_route());
            drop(link);
        },
    );
}

#[test]
fn drop_during_unfinished_frame_is_bounded() {
    let (tx, rx) = channel();
    post_hello(
        move |mut ws| {
            ws.send(Message::text(appeared())).unwrap();
            ws.get_mut().write_all(&[0x81, 126, 0xff, 0xff]).unwrap();
            tx.send(()).unwrap();
            trickle(ws.get_mut(), b" ");
        },
        move |config, backend| {
            let link = Southbound::connect_with_budget(&config, backend.clone(), SHORT).unwrap();
            rx.recv_timeout(LIMIT).unwrap();
            assert!(backend.has_route());
            std::thread::sleep(SHORT / 2);
            drop(link);
        },
    );
}

#[test]
fn idle_and_control_frames_between_fragments_are_valid() {
    let (tx, rx) = channel();
    post_hello(
        move |mut ws| {
            std::thread::sleep(SHORT * 2);
            let text = appeared();
            let (first, last) = text.as_bytes().split_at(30);
            let stream = ws.get_mut();
            stream.write_all(&[1, 30]).unwrap();
            stream.write_all(first).unwrap();
            stream.write_all(&[0x89, 1, 42, 0x8a, 0]).unwrap();
            assert_eq!(ws.read().unwrap(), Message::Pong(vec![42].into()));
            std::thread::sleep(POLL * 3);
            let stream = ws.get_mut();
            assert!(last.len() < 126);
            stream.write_all(&[0x80, last.len() as u8]).unwrap();
            stream.write_all(last).unwrap();
            for _ in 0..5 {
                std::thread::sleep(SHORT / 3);
                ws.send(Message::Ping(Default::default())).unwrap();
                assert!(ws.read().unwrap().is_pong());
            }
            tx.send(()).unwrap();
            assert!(ws.read().unwrap().is_close());
        },
        move |config, backend| {
            let link = Southbound::connect_with_budget(&config, backend.clone(), SHORT).unwrap();
            rx.recv_timeout(LIMIT).unwrap();
            assert!(backend.has_route() && !backend.is_lost());
            drop(link);
        },
    );
}

/// Answers the upgrade by hand, with the first `cut` bytes of a Ping in the
/// same write as the end of the response, and the rest after the client's hello.
fn upgrade_with_ping(mut stream: TcpStream, cut: usize, split_head: bool) -> WebSocket<TcpStream> {
    let mut request = Vec::new();
    while !request.ends_with(b"\r\n\r\n") {
        let mut byte = [0];
        stream.read_exact(&mut byte).unwrap();
        request.push(byte[0]);
    }
    let request = String::from_utf8(request).unwrap();
    let key = request
        .lines()
        .filter_map(|line| line.split_once(": "))
        .find(|(name, _)| name.eq_ignore_ascii_case("sec-websocket-key"))
        .unwrap()
        .1;
    let accept = tungstenite::handshake::derive_accept_key(key.as_bytes());
    let mut bytes = format!(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
    )
    .into_bytes();
    if split_head {
        let last = bytes.split_off(bytes.len() - 1);
        stream.write_all(&bytes).unwrap();
        std::thread::sleep(POLL * 3);
        bytes = last;
    }
    let ping = [0x89, 3, b'a', b'b', b'c'];
    bytes.extend(&ping[..cut]);
    stream.write_all(&bytes).unwrap();
    // Hello bytes prove that the client finished reading the upgrade.
    assert_eq!(stream.peek(&mut [0]).unwrap(), 1);
    stream.write_all(&ping[cut..]).unwrap();
    WebSocket::from_raw_socket(stream, tungstenite::protocol::Role::Server, None)
}

#[test]
fn ping_read_with_upgrade_keeps_idle_link() {
    for (cut, split_head) in [(1, false), (3, false), (3, true), (5, false)] {
        let (tx, rx) = channel();
        post_upgrade(
            move |stream| upgrade_with_ping(stream, cut, split_head),
            move |mut ws| {
                assert_eq!(ws.read().unwrap(), Message::Pong(b"abc".to_vec().into()));
                ws.send(Message::text(appeared())).unwrap();
                std::thread::sleep(SHORT * 2);
                ws.send(Message::Ping(Default::default())).unwrap();
                assert!(ws.read().unwrap().is_pong());
                tx.send(()).unwrap();
                assert!(ws.read().unwrap().is_close());
            },
            move |config, backend| {
                let link =
                    Southbound::connect_with_budget(&config, backend.clone(), SHORT).unwrap();
                rx.recv_timeout(LIMIT).unwrap();
                assert!(backend.has_route() && !backend.is_lost());
                drop(link);
            },
        );
    }
}

/// Consumes TLS records that carry no plaintext, as rustls does.
struct NoPlaintext(HelloIo<UnixStream>);

impl Read for NoPlaintext {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        loop {
            self.0.read(&mut [0; 64])?;
        }
    }
}
impl Write for NoPlaintext {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.write(bytes)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}
impl Stream for NoPlaintext {
    fn clock(&mut self) -> &mut Clock {
        self.0.clock()
    }
    fn settled(&self) -> bool {
        self.0.settled()
    }
}

#[test]
fn only_unfinished_tls_records_expire_an_idle_link() {
    // Handshake record with three payload bytes, whole or missing the last.
    let record = [22, 3, 3, 0, 3, 1, 2, 3];
    for (sent, survives) in [(8, true), (7, false), (4, false)] {
        let (mut peer, stream) = UnixStream::pair().unwrap();
        stream.set_read_timeout(Some(POLL)).unwrap();
        let mut io = GameIo::new(Box::new(NoPlaintext(HelloIo::new(stream, true))));
        io.upgraded = true;
        io.clock().budget = Some(SHORT);
        peer.write_all(&record[..sent]).unwrap();
        let start = Instant::now();
        let mut expired = false;
        while !expired && start.elapsed() < SHORT * 2 {
            expired = io.read(&mut [0; 64]).unwrap_err().kind() == io::ErrorKind::Other;
        }
        assert_eq!(expired, !survives, "{sent} bytes");
    }
}
