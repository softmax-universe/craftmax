//! JSON-RPC 2.0 WebSocket client for the Paper/Fabric adapter.

use crate::Server;
use crate::backend::{Frame, GameBackend};
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tungstenite::client::{IntoClientRequest, client_with_config};
use tungstenite::protocol::WebSocketConfig;
use tungstenite::{Message, WebSocket};

#[cfg(test)]
#[path = "southbound_transport_tests.rs"]
mod transport_tests;

const HANDSHAKE: Duration = Duration::from_secs(2);
const POLL: Duration = Duration::from_millis(10);
const PING: Duration = Duration::from_secs(10);
const SILENCE: Duration = Duration::from_secs(30);
/// Largest game message, as the version 1 Connector enforced.
const MESSAGE_MAX: usize = 1024 * 1024;

fn websocket() -> Option<WebSocketConfig> {
    let config = WebSocketConfig::default()
        .max_message_size(Some(MESSAGE_MAX))
        .max_frame_size(Some(MESSAGE_MAX));
    Some(config)
}

trait Stream: Read + Write + Send {
    fn clock(&mut self) -> &mut Clock;
    /// No partly received TLS record is waiting for more bytes.
    fn settled(&self) -> bool;
}

trait Transport: Read + Write + Send {
    fn read_timeout(&self, timeout: Duration) -> io::Result<()>;
    fn write_timeout(&self, timeout: Duration) -> io::Result<()>;
}

macro_rules! transport {
    ($ty:ty) => {
        impl Transport for $ty {
            fn read_timeout(&self, timeout: Duration) -> io::Result<()> {
                self.set_read_timeout(Some(timeout))
            }
            fn write_timeout(&self, timeout: Duration) -> io::Result<()> {
                self.set_write_timeout(Some(timeout))
            }
        }
    };
}
transport!(TcpStream);
transport!(UnixStream);

#[derive(Default)]
struct Clock {
    hello: Option<Instant>,
    budget: Option<Duration>,
    message: Option<Instant>,
    route: Option<Instant>,
}

impl Clock {
    fn progress(&mut self) {
        if let Some(budget) = self.budget {
            self.message.get_or_insert_with(|| Instant::now() + budget);
        }
    }

    fn check(&self) -> io::Result<()> {
        if let Some(end) = self.message
            && Instant::now() >= self.route.map_or(end, |route| end.min(route))
        {
            // Not TimedOut: that is a retryable idle poll in receive().
            return Err(io::Error::other("game message deadline elapsed"));
        }
        Ok(())
    }

    fn remaining(&self) -> io::Result<Option<Duration>> {
        self.check()?;
        self.hello
            .map(|end| {
                end.checked_duration_since(Instant::now())
                    .filter(|left| !left.is_zero())
                    .ok_or_else(|| {
                        io::Error::new(io::ErrorKind::TimedOut, "game hello deadline elapsed")
                    })
            })
            .transpose()
    }
}

/// TLS record boundaries, counted from the connection's first byte.
#[derive(Default)]
struct Records {
    header: Vec<u8>,
    payload: usize,
}

impl Records {
    fn observe(&mut self, mut bytes: &[u8]) {
        while !bytes.is_empty() {
            if self.payload == 0 {
                self.header.push(bytes[0]);
                bytes = &bytes[1..];
                // Type, two version bytes, then the length.
                if let [_, _, _, high, low] = self.header[..] {
                    self.payload = u16::from_be_bytes([high, low]).into();
                    self.header.clear();
                }
            } else {
                let take = self.payload.min(bytes.len());
                self.payload -= take;
                bytes = &bytes[take..];
            }
        }
    }

    fn complete(&self) -> bool {
        self.payload == 0 && self.header.is_empty()
    }
}

// Start timing below TLS, even if rustls never produces plaintext. After
// hello keep the socket's short idle poll, checking expiry on every I/O.
struct HelloIo<T> {
    inner: T,
    clock: Clock,
    /// Only when the stream carries TLS.
    records: Option<Records>,
}

impl<T> HelloIo<T> {
    fn new(inner: T, tls: bool) -> Self {
        Self {
            inner,
            clock: Clock::default(),
            records: tls.then(Records::default),
        }
    }
}

impl<T: Transport> Read for HelloIo<T> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if let Some(remaining) = self.clock.remaining()? {
            self.inner.read_timeout(remaining)?;
        }
        let n = self.inner.read(buffer)?;
        if n > 0 {
            self.clock.progress();
            if let Some(records) = &mut self.records {
                records.observe(&buffer[..n]);
            }
        }
        self.clock.check()?;
        Ok(n)
    }
}

impl<T: Transport> Write for HelloIo<T> {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        if let Some(remaining) = self.clock.remaining()? {
            self.inner.write_timeout(remaining)?;
        }
        self.inner.write(buffer)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.clock.remaining()?;
        self.inner.flush()
    }
}

impl<T: Transport> Stream for HelloIo<T> {
    fn clock(&mut self) -> &mut Clock {
        &mut self.clock
    }
    fn settled(&self) -> bool {
        self.records.as_ref().is_none_or(Records::complete)
    }
}

impl Stream for rustls::StreamOwned<rustls::ClientConnection, HelloIo<TcpStream>> {
    fn clock(&mut self) -> &mut Clock {
        self.sock.clock()
    }
    fn settled(&self) -> bool {
        self.sock.settled()
    }
}

// Observe plaintext before tungstenite buffers it. One read may contain
// several messages and a partial next header. Retain only header bytes;
// tungstenite still owns validation, payload assembly and control replies.
#[derive(Default)]
struct Boundaries {
    header: Vec<u8>,
    payload: u64,
    fragmented: bool,
}

impl Boundaries {
    fn pending(&self) -> bool {
        self.payload != 0 || !self.header.is_empty() || self.fragmented
    }

    fn observe(&mut self, mut bytes: &[u8], clock: &mut Clock) -> io::Result<()> {
        use tungstenite::protocol::frame::{FrameHeader, coding::OpCode};
        while !bytes.is_empty() {
            clock.progress();
            if self.payload == 0 {
                self.header.push(bytes[0]);
                bytes = &bytes[1..];
                let Some((header, len)) = FrameHeader::parse(&mut io::Cursor::new(&self.header))
                    .map_err(io::Error::other)?
                else {
                    continue;
                };
                self.header.clear();
                self.payload = len;
                if matches!(header.opcode, OpCode::Data(_)) {
                    self.fragmented = !header.is_final;
                }
            }
            let take = self.payload.min(bytes.len() as u64);
            self.payload -= take;
            bytes = &bytes[take as usize..];
            if self.payload == 0 && !self.fragmented {
                clock.message = None;
            }
        }
        Ok(())
    }
}

struct GameIo {
    stream: Box<dyn Stream>,
    frames: Boundaries,
    upgraded: bool,
    /// The last upgrade byte ended a line, so another line end ends the head.
    line_end: bool,
    /// Bytes read past the upgrade head, returned by the following reads.
    held: Vec<u8>,
}

impl GameIo {
    fn new(stream: Box<dyn Stream>) -> Self {
        Self {
            stream,
            frames: Boundaries::default(),
            upgraded: false,
            line_end: false,
            held: Vec::new(),
        }
    }

    /// End an upgrade read at every blank line. Tungstenite then never takes
    /// WebSocket bytes along with the response, where they would go unobserved.
    /// An extra split is harmless: it just reads the rest of the head next.
    fn split_upgrade(&mut self, bytes: &[u8]) -> usize {
        for (i, byte) in bytes.iter().enumerate() {
            match byte {
                b'\n' if self.line_end => {
                    self.held.splice(0..0, bytes[i + 1..].iter().copied());
                    return i + 1;
                }
                b'\n' => self.line_end = true,
                b'\r' => {}
                _ => self.line_end = false,
            }
        }
        bytes.len()
    }

    fn clock(&mut self) -> &mut Clock {
        self.stream.clock()
    }
}

impl Read for GameIo {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = if self.held.is_empty() {
            let result = self.stream.read(buf);
            // A TLS record without plaintext (session ticket, key update)
            // starts the clock too. Once the link idles with nothing partly
            // received, no message is unfinished.
            if let Err(e) = &result
                && matches!(
                    e.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                )
                && !self.frames.pending()
                && self.stream.settled()
            {
                self.clock().message = None;
            }
            result?
        } else {
            let n = self.held.len().min(buf.len());
            buf[..n].copy_from_slice(&self.held[..n]);
            self.held.drain(..n);
            n
        };
        self.clock().check()?;
        if !self.upgraded {
            return Ok(self.split_upgrade(&buf[..n]));
        }
        self.frames.observe(&buf[..n], self.stream.clock())?;
        Ok(n)
    }
}
impl Write for GameIo {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.stream.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.stream.flush()
    }
}

type Socket = WebSocket<GameIo>;
type SetTimeout = Box<dyn Fn(Duration, Duration) -> io::Result<()>>;

#[derive(Deserialize)]
struct Incoming<'a> {
    id: Option<String>,
    method: Option<String>,
    #[serde(borrow)]
    params: Option<&'a RawValue>,
    #[serde(borrow)]
    result: Option<&'a RawValue>,
    #[serde(borrow)]
    error: Option<&'a RawValue>,
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn peer_credentials(stream: &UnixStream) -> io::Result<(u32, u32)> {
    use std::os::fd::AsRawFd;
    let mut cred = libc::ucred {
        pid: 0,
        uid: 0,
        gid: 0,
    };
    let mut len = std::mem::size_of_val(&cred) as libc::socklen_t;
    // SAFETY: `cred` is live writable storage of exactly `len` bytes.
    let rc = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&raw mut cred).cast(),
            &mut len,
        )
    };
    if rc != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((cred.uid, cred.pid as u32))
}

#[cfg(target_os = "macos")]
fn peer_credentials(stream: &UnixStream) -> io::Result<(u32, u32)> {
    use std::os::fd::AsRawFd;
    let (mut uid, mut gid, mut pid) = (0, 0, 0 as libc::pid_t);
    let mut len = std::mem::size_of_val(&pid) as libc::socklen_t;
    // SAFETY: all outputs are live storage of the sizes passed.
    let failed = unsafe {
        libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) != 0
            || libc::getsockopt(
                stream.as_raw_fd(),
                libc::SOL_LOCAL,
                libc::LOCAL_PEERPID,
                (&raw mut pid).cast(),
                &mut len,
            ) != 0
    };
    if failed {
        return Err(io::Error::last_os_error());
    }
    Ok((uid, pid as u32))
}

fn open_unix(server: &Server, path: &str) -> Result<(Socket, SetTimeout), String> {
    let path = Path::new(path.strip_suffix(":/").unwrap_or(path));
    let parent = path.parent().ok_or("socket has no parent")?;
    // SAFETY: geteuid has no preconditions.
    let own = unsafe { libc::geteuid() };
    let uid = server.peer_uid.unwrap_or(own);
    let dir = std::fs::symlink_metadata(parent).map_err(|e| e.to_string())?;
    let sock = std::fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !dir.is_dir() || dir.uid() != uid || dir.mode() & 0o777 != 0o700 {
        return Err("socket parent must be an owned 0700 directory".into());
    }
    if !sock.file_type().is_socket() || sock.uid() != uid || sock.mode() & 0o777 != 0o600 {
        return Err("socket must be an owned 0600 socket".into());
    }
    let stream = UnixStream::connect(path).map_err(|e| e.to_string())?;
    let (peer_uid, peer_pid) = peer_credentials(&stream).map_err(|e| e.to_string())?;
    if peer_uid != uid || server.peer_pid.is_some_and(|pid| pid != peer_pid) {
        return Err("unauthenticated: game peer mismatch".into());
    }
    let control = stream.try_clone().map_err(|e| e.to_string())?;
    let timeout: SetTimeout = Box::new(move |read, write| {
        control.set_read_timeout(Some(read))?;
        control.set_write_timeout(Some(write))
    });
    timeout(HANDSHAKE, HANDSHAKE).map_err(|e| e.to_string())?;
    let request = "ws://localhost/"
        .into_client_request()
        .map_err(|e| e.to_string())?;
    let boxed: Box<dyn Stream> = Box::new(HelloIo::new(stream, false));
    let (socket, _) =
        client_with_config(request, GameIo::new(boxed), websocket()).map_err(|e| e.to_string())?;
    Ok((socket, timeout))
}

/// Only TCP failures may advance to another address. Once connected, TLS,
/// WebSocket and hello failures must propagate without replaying a session.
/// Each attempt gets an equal share of the time left, so an address that never
/// answers cannot use up the budget of the ones after it.
fn connect_candidates<T>(
    addresses: impl IntoIterator<Item = SocketAddr>,
    deadline: Instant,
    mut connect: impl FnMut(&SocketAddr, Duration) -> io::Result<T>,
) -> io::Result<T> {
    let mut last = io::Error::new(io::ErrorKind::NotFound, "server address not found");
    let mut addresses = addresses.into_iter().collect::<Vec<_>>().into_iter();
    while let Some(address) = addresses.next() {
        let untried = addresses.len() as u32 + 1;
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "TCP connection deadline elapsed",
            ));
        }
        // `connect_timeout` rejects a zero duration.
        let share = (remaining / untried).max(Duration::from_nanos(1));
        match connect(&address, share) {
            Ok(stream) => return Ok(stream),
            Err(error) => last = error,
        }
    }
    Err(last)
}

fn open_network(url: &str) -> Result<(Socket, SetTimeout), String> {
    open_network_resolved(url, |host, port| {
        (host, port).to_socket_addrs().map(Iterator::collect)
    })
}

fn open_network_resolved(
    url: &str,
    resolve: impl FnOnce(&str, u16) -> io::Result<Vec<SocketAddr>>,
) -> Result<(Socket, SetTimeout), String> {
    let request = url.into_client_request().map_err(|e| e.to_string())?;
    let uri = request.uri().clone();
    let host = uri.host().ok_or("server URL has no host")?;
    let tls = match uri.scheme_str() {
        Some("wss") => true,
        Some("ws") if ["127.0.0.1", "[::1]", "localhost"].contains(&host) => false,
        _ => return Err("non-loopback endpoints require wss".into()),
    };
    if uri.query().is_some() || uri.authority().is_some_and(|a| a.as_str().contains('@')) {
        return Err("server URL must not carry credentials or a query".into());
    }
    let port = uri.port_u16().unwrap_or(if tls { 443 } else { 80 });
    let addresses = resolve(host.trim_matches(['[', ']']), port).map_err(|e| e.to_string())?;
    let stream = connect_candidates(
        addresses,
        Instant::now() + HANDSHAKE,
        TcpStream::connect_timeout,
    )
    .map_err(|e| e.to_string())?;
    let control = stream.try_clone().map_err(|e| e.to_string())?;
    let timeout: SetTimeout = Box::new(move |read, write| {
        control.set_read_timeout(Some(read))?;
        control.set_write_timeout(Some(write))
    });
    timeout(HANDSHAKE, HANDSHAKE).map_err(|e| e.to_string())?;
    let stream = HelloIo::new(stream, tls);
    let boxed: Box<dyn Stream> = if tls {
        let roots =
            rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let config = rustls::ClientConfig::builder_with_provider(Arc::new(ring_provider()))
            .with_safe_default_protocol_versions()
            .map_err(|e| e.to_string())?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let name = host
            .trim_matches(['[', ']'])
            .to_owned()
            .try_into()
            .map_err(|_| "invalid TLS server name")?;
        let client =
            rustls::ClientConnection::new(Arc::new(config), name).map_err(|e| e.to_string())?;
        Box::new(rustls::StreamOwned::new(client, stream))
    } else {
        Box::new(stream)
    };
    let (socket, _) =
        client_with_config(request, GameIo::new(boxed), websocket()).map_err(|e| e.to_string())?;
    Ok((socket, timeout))
}

// Same provider as the rest of the Coglet stack; newer rustls flags it as not post-quantum.
#[allow(deprecated)]
fn ring_provider() -> rustls::crypto::CryptoProvider {
    rustls::crypto::ring::default_provider()
}

pub(crate) struct Southbound {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Southbound {
    /// Dial, `hello`, and wait briefly for the body to appear.
    pub fn connect(server: &Server, backend: Arc<GameBackend>) -> Result<Self, String> {
        Self::connect_with_budget(server, backend, HANDSHAKE)
    }

    fn connect_with_budget(
        server: &Server,
        backend: Arc<GameBackend>,
        budget: Duration,
    ) -> Result<Self, String> {
        let unix = server.url.strip_prefix("ws+unix://");
        let (mut socket, timeout) = match unix {
            Some(path) => open_unix(server, path)?,
            None => open_network(&server.url)?,
        };
        let token = match (&server.token, unix) {
            (Some(token), _) => token.clone(),
            (None, Some(_)) => "unix-peer".into(),
            (None, None) => return Err("network endpoints require a token".into()),
        };
        let mut params = json!({"version": "0.1", "token": token,
            "extensions": ["owner_snapshot_v1"]});
        let deadline = Instant::now() + HANDSHAKE;
        let mut reply = hello(&mut socket, &params, &timeout, deadline)?;
        // An older adapter refuses the extension: retry once without it.
        if reply["error"]["data"]["code"] == "bad_args" {
            params.as_object_mut().map(|p| p.remove("extensions"));
            reply = hello(&mut socket, &params, &timeout, deadline)?;
        }
        if reply["id"] != "hello" || reply["result"]["version"] != "0.1" {
            return Err("game server refused hello".into());
        }
        let (sender, frames) = channel();
        backend.attach(sender, &reply["result"]["limits"]);

        timeout(POLL, HANDSHAKE).map_err(|e| e.to_string())?;
        let mut seq = 0;
        let deadline = Instant::now() + HANDSHAKE;
        let io = socket.get_mut();
        let pending = io.frames.pending() || !io.held.is_empty();
        let clock = io.clock();
        clock.hello = None;
        clock.route = Some(deadline);
        clock.budget = Some(budget);
        if pending {
            clock.progress();
        }
        while !backend.has_route() && Instant::now() < deadline {
            if let Err(error) = receive(&mut socket, &backend, &mut seq) {
                backend.lost();
                return Err(error);
            }
        }
        if !backend.has_route() {
            socket.get_mut().clock().check().map_err(|e| {
                backend.lost();
                e.to_string()
            })?;
        }
        socket.get_mut().clock().route = None;
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let thread = std::thread::spawn(move || {
            if run(socket, &backend, &frames, &flag, seq).is_err() {
                backend.lost();
            }
        });
        Ok(Self {
            stop,
            thread: Some(thread),
        })
    }
}

impl Drop for Southbound {
    /// Queued frames, including the final stop, are flushed before closing.
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn hello(
    socket: &mut Socket,
    params: &Value,
    timeout: &SetTimeout,
    deadline: Instant,
) -> Result<Value, String> {
    socket.get_mut().upgraded = true;
    socket.get_mut().clock().hello = Some(deadline);
    let budget = || {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("game hello deadline elapsed".to_owned());
        }
        timeout(remaining, remaining).map_err(|e| e.to_string())
    };
    let request = json!({"jsonrpc": "2.0", "id": "hello", "method": "hello", "params": params});
    budget()?;
    socket
        .send(Message::text(request.to_string()))
        .map_err(|e| e.to_string())?;
    loop {
        budget()?;
        match socket.read().map_err(|e| e.to_string())? {
            Message::Text(text) => {
                budget()?;
                return serde_json::from_str(&text).map_err(|e| e.to_string());
            }
            Message::Ping(_) => {
                // Tungstenite queues the matching Pong on read. Flush it now:
                // a server may wait for it before sending the hello response.
                budget()?;
                socket.flush().map_err(|e| e.to_string())?;
            }
            Message::Pong(_) => {}
            _ => return Err("hello reply must be text".into()),
        }
    }
}

/// Returns whether a frame arrived.
fn receive(socket: &mut Socket, backend: &GameBackend, seq: &mut u64) -> Result<bool, String> {
    let result = socket.read();
    socket
        .get_mut()
        .clock()
        .check()
        .map_err(|e| e.to_string())?;
    let text = match result {
        Ok(Message::Text(text)) => text,
        Ok(Message::Ping(_) | Message::Pong(_)) => return Ok(true),
        Ok(_) => return Err("unexpected game frame".into()),
        Err(tungstenite::Error::Io(e))
            if matches!(
                e.kind(),
                io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut | io::ErrorKind::Interrupted
            ) =>
        {
            return Ok(false);
        }
        Err(e) => return Err(e.to_string()),
    };
    let message: Incoming = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if let Some(method) = message.method {
        let params = message.params.ok_or("notification without params")?.get();
        let next =
            serde_json::from_str::<Value>(params).map_err(|e| e.to_string())?["seq"].as_u64();
        if next != Some(*seq + 1) {
            return Err("event sequence gap or regression".into());
        }
        *seq += 1;
        backend.notification(&method, params)?;
        Ok(true)
    } else {
        let id = message.id.ok_or("response without id")?;
        backend.response(
            &id,
            message.result.map(RawValue::get),
            message.error.map(RawValue::get),
        )?;
        Ok(true)
    }
}

fn run(
    mut socket: Socket,
    backend: &GameBackend,
    frames: &Receiver<Frame>,
    stop: &AtomicBool,
    mut seq: u64,
) -> Result<(), String> {
    let (mut heard, mut pinged) = (Instant::now(), Instant::now());
    loop {
        // A half-open game link must not look healthy.
        if heard.elapsed() >= SILENCE {
            return Err("game server silent".into());
        }
        if pinged.elapsed() >= PING {
            socket
                .send(Message::Ping(Default::default()))
                .map_err(|e| e.to_string())?;
            pinged = Instant::now();
        }
        // A stuck control loop cannot expire or revoke anything: let go.
        if backend.stalled() {
            return Err("control loop stalled".into());
        }
        if backend.stop_overdue() {
            return Err("game did not confirm a safety stop".into());
        }
        let stopping = stop.load(Ordering::SeqCst);
        for frame in frames.try_iter() {
            if frame.fence.is_some_and(|f| f.is_stopped())
                || frame.until.is_some_and(|until| Instant::now() >= until)
            {
                continue;
            }
            socket
                .send(Message::text(frame.text))
                .map_err(|e| e.to_string())?;
        }
        if stopping {
            let _ = socket.close(None);
            let _ = socket.flush();
            return Ok(());
        }
        if receive(&mut socket, backend, &mut seq)? {
            heard = Instant::now();
        }
    }
}
