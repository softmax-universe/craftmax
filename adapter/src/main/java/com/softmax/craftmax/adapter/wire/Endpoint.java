package com.softmax.craftmax.adapter.wire;

import com.softmax.craftmax.adapter.core.ActionHandler;
import com.softmax.craftmax.adapter.core.Session;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;
import org.java_websocket.WebSocket;
import org.java_websocket.drafts.Draft;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.framing.CloseFrame;
import org.java_websocket.framing.Framedata;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.protocols.Protocol;
import org.java_websocket.server.WebSocketServer;

/**
 * The adapter's WebSocket endpoint. Network threads parse and validate; everything that touches helpers runs on
 * the server thread through {@code serverThread}; each connection has its own writer ({@link Outbox}).
 *
 * <p>One runtime connection at a time: a second valid {@code hello} replaces the first, which is closed with
 * 4003. Liveness: a ping every {@code pingMs}; a connection silent for {@code silenceMs} is dropped.
 */
public final class Endpoint extends WebSocketServer {
	/** Close code for a connection that went silent. */
	public static final int CLOSE_SILENT = CloseFrame.GOING_AWAY;

	/** Per-connection state, attached to the socket. */
	private final class Conn {
		final Peer ws;
		final Outbox out;
		final int n;
		final Session session;
		// Set on the receiving thread before publishing this connection through active.
		boolean greeted;
		boolean ownerSnapshot;
        boolean worldIdentity;
        boolean serverHealth;
        boolean localGeometry;
		volatile boolean ready;
		volatile long lastSeen = System.currentTimeMillis();

		Conn(Peer ws, int n) {
			this.ws = ws;
			this.n = n;
			this.out = new Outbox(ws, EndpointConfig.OUTBOX, t -> trace.accept("conn " + n + " >> " + t));
			var limits = new com.softmax.craftmax.adapter.core.ActionLimits(cfg.actionsPerSConnection(), cfg.actionsPerSBody(), () -> System.nanoTime() / 1_000_000L);
            this.session = new Session(handler, limits::admit);
		}
	}

	private final EndpointConfig cfg;
    private final java.util.Set<Conn> peers = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private TlsListener tlsListener;
    private boolean mutualTls;
    private boolean serverHealth;
    /** Enable only for adapters with an authoritative tick sampler, before start. */
    public void enableServerHealth() { serverHealth = true; }
    private java.util.function.Predicate<String> tokenVerifier;

    /** Install the operator secret-file verifier before start; reread on each hello. */
    public void tokenVerifier(java.util.function.Predicate<String> verifier) {
        this.tokenVerifier = java.util.Objects.requireNonNull(verifier);
    }

    /** Configure encryption before start; session dispatch remains transport-neutral. */
    public void secure(javax.net.ssl.SSLContext context, boolean rawTls, boolean mutualTls) {
        this.mutualTls = mutualTls;
        if (rawTls) {
            tlsListener = new TlsListener(context, cfg.bind(), cfg.port(), mutualTls, codec, new TlsListener.Events() {
                public Object opened(Peer peer) { return openedPeer(peer); }
                public void message(Object state, String text) { receive((Conn)state, text); }
                public void closed(Object state, int code) { closedPeer((Conn)state, code); }
                public void pong(Object state) { ((Conn)state).lastSeen = System.currentTimeMillis(); }
            });
        } else {
            var parameters = context.getDefaultSSLParameters();
            parameters.setNeedClientAuth(mutualTls);
            setWebSocketFactory(new org.java_websocket.server.SSLParametersWebSocketServerFactory(context, parameters));
        }
    }
    @Override public void start() {
        if (tlsListener == null) super.start();
        else { tlsListener.start(); onStart(); }
    }
    @Override public int getPort() { return tlsListener == null ? super.getPort() : tlsListener.port(); }

	private final Codec codec;
	private final Executor serverThread;
	private final ActionHandler handler;
	private final Logger log;
	private final AtomicReference<Conn> active = new AtomicReference<>();
    // Server-thread publication fence. Network hello may replace active while an old task is ticking.
    private Conn publishing;
	private final AtomicInteger connections = new AtomicInteger();
	private final ScheduledExecutorService liveness;
	private volatile boolean listening;
	private volatile Consumer<String> trace = t -> {};

	public Endpoint(EndpointConfig cfg, Schemas schemas, Executor serverThread, ActionHandler handler, Logger log) {
		super(new InetSocketAddress(cfg.bind(), cfg.port()), drafts());
		this.cfg = cfg;
		this.codec = new Codec(schemas);
		this.serverThread = serverThread;
		this.handler = handler;
		this.log = log;
		setReuseAddr(true);
		setConnectionLostTimeout(0);   // our own liveness below: the wire's 10 s ping and 30 s silence
		liveness = Executors.newSingleThreadScheduledExecutor(r -> {
			Thread t = new Thread(r, "craftmax-liveness");
			t.setDaemon(true);
			return t;
		});
	}

	private static List<Draft> drafts() {
		return List.of(new Draft_6455(Collections.emptyList(), List.of(new Protocol("")), EndpointConfig.MAX_FRAME_BYTES));
	}

	/** Logs every message in and out at FINE, or sends them to a test. */
	public void trace(Consumer<String> t) {
		this.trace = t;
	}

	public int statePerSMax() { return cfg.statePerSMax(); }

	/** Whether a runtime has said a valid {@code hello} and is still connected. */
	public boolean connected() {
		Conn c = active.get();
		return c != null && c.ws.isOpen();
	}

    /** Transport-thread custody check for an already admitted server-thread task. */
    public boolean connected(Object session) {
        Conn c = active.get();
        return c != null && c.session == session && c.ready && c.ws.isOpen();
    }

    /** Match a staff command to the authenticated session installed on the server thread. */
    public boolean connected(Object session, String nonce) {
        return session instanceof Session current && current.nonce().equals(nonce) && connected(session);
    }

	@Override public void onStart() {
		listening = true;
		log.info("endpoint listening on " + cfg.bind() + ":" + getPort());
		// A bound socket is visible before this callback. Shutdown may already have begun.
		synchronized (liveness) {
			if (!liveness.isShutdown())
				liveness.scheduleAtFixedRate(this::checkLiveness, cfg.pingMs(), cfg.pingMs(), TimeUnit.MILLISECONDS);
		}
	}

	public void shutdown() throws InterruptedException {
		synchronized (liveness) {
			liveness.shutdownNow();
		}
		// Do not hold the lifecycle lock while joining the selector, which runs onStart.
		if (tlsListener == null) stop(1000); else tlsListener.close();
	}

	@Override public void onOpen(WebSocket ws, ClientHandshake handshake) {
        Conn c = openedPeer(new Peer() {
            public boolean isOpen() { return ws.isOpen(); }
            public void send(String text) { ws.send(text); }
            public void close(int code, String reason) { ws.close(code, reason); }
            public void ping() { ws.sendPing(); }
        });
        ws.setAttachment(c);
	}

    private Conn openedPeer(Peer peer) {
        Conn c = new Conn(peer, connections.incrementAndGet());
        peers.add(c);
        Thread t = new Thread(c.out, "craftmax-out-" + c.n);
        t.setDaemon(true); t.start(); return c;
    }
    @Override public void onWebsocketClosing(WebSocket ws, int code, String reason, boolean remote) {
        Conn c = ws.getAttachment();
        if (c != null) com.softmax.craftmax.adapter.core.CloseDiagnostic.record("java-closing", c.session, "conn=" + c.n + " code=" + code + " remote=" + remote);
        super.onWebsocketClosing(ws, code, reason, remote);
    }
    @Override public void onClose(WebSocket ws, int code, String reason, boolean remote) {
        closedPeer(ws.getAttachment(), code);
    }
    private void closedPeer(Conn c, int code) {
        if (c == null || !peers.remove(c)) return;
        com.softmax.craftmax.adapter.core.CloseDiagnostic.record("java-closed", c.session, "conn=" + c.n + " code=" + code);
		c.out.stop();
		active.compareAndSet(c, null);
		serverThread.execute(() -> {
            com.softmax.craftmax.adapter.core.CloseDiagnostic.record("server-close-callback", c.session, "conn=" + c.n + " code=" + code);
            c.session.close();
            if (publishing == c) publishing = null;
            handler.closed(c.session);
        });
		log.info("conn " + c.n + " closed (" + code + ")");
	}

	@Override public void onError(WebSocket ws, Exception e) {
		if (ws == null && !listening) {
			log.log(Level.SEVERE, "endpoint cannot listen on " + cfg.bind() + ":" + cfg.port()
					+ "; check bind and port in config.yml (address must be local and port unused)", e);
		} else {
			log.log(Level.WARNING, "endpoint transport error", e);
		}
	}

	@Override public void onWebsocketPong(WebSocket ws, Framedata f) {
		Conn c = ws.getAttachment();
		if (c != null) c.lastSeen = System.currentTimeMillis();
	}

	@Override public void onMessage(WebSocket ws, ByteBuffer bytes) {
		Conn c = ws.getAttachment();
		c.lastSeen = System.currentTimeMillis();
		send(c, codec.error(null, ErrorCode.BAD_MESSAGE, "messages are text frames"));
	}

	@Override public void onMessage(WebSocket ws, String text) {
        receive(ws.getAttachment(), text);
    }
    private void receive(Conn c, String text) {
        c.lastSeen = System.currentTimeMillis();
        // Hello carries a bearer credential: never trace raw inbound payloads.
        trace.accept("conn " + c.n + " << [request]");
		switch (codec.decode(text)) {
			case Inbound.Refused r -> {
				// Before hello, a well-formed request that isn't hello is a request before hello.
				boolean early = !c.ready && !"hello".equals(r.method())
						&& (r.error() == ErrorCode.UNKNOWN_OP || r.error() == ErrorCode.BAD_ARGS);
				ErrorCode e = early ? ErrorCode.BAD_MESSAGE : r.error();
				String detail = e == r.error() ? r.detail() : "send hello first";
				send(c, codec.error(r.id(), e, detail));
			}
			case Inbound.Hello h -> hello(c, h);
			case Inbound.Call call -> {
				if (!c.ready) {
					send(c, codec.error(call.id(), ErrorCode.BAD_MESSAGE, "send hello first"));
					return;
				}
				var action = codec.action(call);
				serverThread.execute(() -> {
                    if (active.get() == c && publishing == c && c.ready && c.ws.isOpen())
                        c.session.submit(action, result -> send(c, codec.sessionResult(action.id(), result, c.localGeometry)));
                });
			}
		}
	}

	private void hello(Conn c, Inbound.Hello h) {
		if (!mutualTls && !tokenMatches(h.token())) {
			refuseAndClose(c, h.id(), ErrorCode.UNAUTHORIZED, "bad token");
			return;
		}
		if (!h.version().equals(Schemas.VERSION)) {
			refuseAndClose(c, h.id(), ErrorCode.UNSUPPORTED_VERSION, "this adapter serves " + Schemas.VERSION + ", not " + h.version());
			return;
		}
		if (c.greeted) {
			sendHello(c, h.id());
			return;
		}
		c.session.policyRevision(h.policyRevision());
		c.greeted = true;
		c.ownerSnapshot = h.ownerSnapshot();
        c.worldIdentity = h.worldIdentity();
        c.localGeometry = h.localGeometry();
        c.serverHealth = serverHealth && h.serverHealth();
		c.ready = true;
		Conn old = active.getAndSet(c);
		if (old != null && old != c) {
			old.ready = false;
			old.out.close(ErrorCode.CLOSE_REPLACED, "replaced");
			log.info("conn " + old.n + " replaced by conn " + c.n);
		}
		sendHello(c, h.id());
        serverThread.execute(() -> {
            if (active.get() != c || !c.ready || publishing == c) return;
            Conn previous = publishing;
            publishing = null;
            if (previous != null && previous != c) { previous.session.close(); handler.closed(previous.session); }
            publishing = c;
            handler.opened(c.session);
        });
		log.info("conn " + c.n + " said hello (" + Schemas.VERSION + ")");
	}

	private void sendHello(Conn c, String id) {
		var hello = codec.helloResult(id, cfg);
		var result = (com.fasterxml.jackson.databind.node.ObjectNode) hello.get("result");
		result.put("session", c.session.nonce());
        if (c.serverHealth) result.putArray("capabilities").add("server.health");
		if (c.ownerSnapshot || c.worldIdentity || c.localGeometry) {
            var extensions = result.putArray("extensions");
            if (c.ownerSnapshot) extensions.add(Codec.OWNER_SNAPSHOT_V1);
            if (c.worldIdentity) extensions.add("world_identity_v1");
            if (c.localGeometry) extensions.add("local_geometry_v1");
        }
		send(c, hello);
	}

	private void refuseAndClose(Conn c, String id, ErrorCode e, String detail) {
		send(c, codec.error(id, e, detail));
		c.out.close(e.close, e.dataCode);
		log.info("conn " + c.n + " refused: " + e.dataCode);
	}

	private boolean tokenMatches(String token) {
        if (tokenVerifier != null) {
            try { return tokenVerifier.test(token); } catch (RuntimeException e) { return false; }
        }
		return MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), cfg.token().getBytes(StandardCharsets.UTF_8));
	}

	private void send(Conn c, com.fasterxml.jackson.databind.JsonNode msg) {
		String text = codec.text(msg);
        if (text.getBytes(StandardCharsets.UTF_8).length > EndpointConfig.MAX_RECEIPT_FRAME_BYTES) {
            c.out.close(1009, "outbound frame too large");
            return;
        }
        c.out.send(text);
	}

    /** Publish from the server thread, after hello's result and before subsequent events. */
    public void event(String method, String body, java.util.Map<String, Object> data) {
        Conn c = publishing;
        if (c != null && active.get() == c && c.ready && c.ws.isOpen() && codec.publishable(method, data, c.ownerSnapshot)) {
            if (method.equals("mc.state") && !c.worldIdentity) {
                data = new java.util.LinkedHashMap<>(data); data.remove("world_id");
            }
            var frame = codec.sessionEvent(method, c.session.nextSeq(), System.currentTimeMillis(), body,
                data, c.ownerSnapshot, c.localGeometry, cfg.stateBytesMax());
            if (frame != null) send(c, frame);
        }
    }

    /** Server-thread telemetry shares the session event sequence, but no helper route. */
    public void serverHealth(double tps, double mspt, long at) {
        Conn c = publishing;
        if (c == null || active.get() != c || !c.ready || !c.serverHealth || !c.ws.isOpen()) return;
        if (!Double.isFinite(tps) || !Double.isFinite(mspt) || tps < 0 || mspt < 0 || at < 0) return;
        var frame = codec.event("server.health", c.session.nextSeq(), at, null, java.util.Map.of());
        var params = (com.fasterxml.jackson.databind.node.ObjectNode) frame.get("params");
        params.remove(java.util.List.of("body", "data"));
        params.put("tps", Math.min(20, tps));
        params.put("mspt", mspt);
        send(c, frame);
    }

	private void checkLiveness() {
		long now = System.currentTimeMillis();
        for (Conn c : peers) {
            Peer ws = c.ws;
            if (!ws.isOpen()) continue;
			try {
				if (now - c.lastSeen > cfg.silenceMs()) {
					log.info("conn " + c.n + " silent for " + (now - c.lastSeen) + " ms; closing");
					ws.close(CLOSE_SILENT, "silent");
				} else {
					ws.ping();
				}
			} catch (RuntimeException e) {
				log.log(Level.FINE, "liveness check on conn " + c.n, e);
			}
		}
	}
}