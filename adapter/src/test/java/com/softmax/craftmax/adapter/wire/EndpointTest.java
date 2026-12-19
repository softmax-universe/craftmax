package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.softmax.craftmax.adapter.core.ActionHandler;
import java.net.ServerSocket;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** The endpoint over a real socket, with the server thread played by a direct executor. */
class EndpointTest {
	static final ObjectMapper JSON = new ObjectMapper();
	static final String TOKEN = "s3cret";

	Endpoint endpoint;
	int port;

	static final class Client extends WebSocketClient {
		final BlockingQueue<String> in = new LinkedBlockingQueue<>();
		final CompletableFuture<Integer> closed = new CompletableFuture<>();
		volatile boolean answerPings = true;

		Client(int port) {
			super(URI.create("ws://127.0.0.1:" + port));
			setConnectionLostTimeout(0);
		}

		@Override public void onOpen(ServerHandshake h) {}
		@Override public void onMessage(String m) { in.add(m); }
		@Override public void onClose(int code, String reason, boolean remote) { closed.complete(code); }
		@Override public void onError(Exception e) {}

		@Override public void onWebsocketPing(org.java_websocket.WebSocket conn, org.java_websocket.framing.Framedata f) {
			if (answerPings) super.onWebsocketPing(conn, f);
		}

		JsonNode next() throws Exception {
			String m = in.poll(5, TimeUnit.SECONDS);
			assertNotNull(m, "no message within 5 s");
			return JSON.readTree(m);
		}

		JsonNode call(String text) throws Exception {
			send(text);
			return next();
		}
	}

	static String hello(String id, String version, String token) {
		return "{\"jsonrpc\":\"2.0\",\"id\":\"" + id + "\",\"method\":\"hello\",\"params\":{\"version\":\"" + version + "\",\"token\":\"" + token + "\"}}";
	}

    @Test void authenticatedHelloBindsPolicyRevisionOnceAndReplacementGetsFreshBinding() throws Exception {
        var sessions = new java.util.concurrent.CopyOnWriteArrayList<com.softmax.craftmax.adapter.core.Session>();
        ActionHandler handler = new ActionHandler() {
            public void handle(com.softmax.craftmax.adapter.core.Action a, java.util.function.Consumer<com.softmax.craftmax.adapter.core.Result> done) {}
            public void opened(Object c) { sessions.add((com.softmax.craftmax.adapter.core.Session)c); }
        };
        endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", port, TOKEN, "test-a"), SpecExamplesTest.SCHEMAS,
            Runnable::run, handler, Logger.getLogger("test"));
        endpoint.start(); awaitListening();
        Client first = new Client(port), second = new Client(port);
        try {
            assertTrue(first.connectBlocking());
            ObjectNode request = (ObjectNode)JSON.readTree(hello("h1", "0.1", TOKEN));
            ((ObjectNode)request.get("params")).put("policyRevision", "rev-1");
            String nonce = first.call(request.toString()).path("result").path("session").asText();
            ((ObjectNode)request.get("params")).put("policyRevision", "rev-2");
            first.call(request.toString());
            assertEquals("rev-1", sessions.getFirst().policyRevision());
            assertTrue(second.connectBlocking()); second.call(request.toString());
            for (int i = 0; i < 100 && sessions.size() < 2; i++) Thread.sleep(10);
            assertEquals("rev-2", sessions.getLast().policyRevision());
            assertNotEquals(nonce, sessions.getLast().nonce());
        } finally { first.closeBlocking(); second.closeBlocking(); }
    }

    private static String poseHello(String id) throws Exception {
        var extended = (ObjectNode) JSON.readTree(hello(id, "0.1", TOKEN));
        ((ObjectNode) extended.get("params")).putArray("extensions").add("owner_snapshot_v1");
        return extended.toString();
    }

	@BeforeEach void allocatePort() throws Exception {
		try (ServerSocket s = new ServerSocket(0)) {
			port = s.getLocalPort();
		}
    }

    private void startDefault() throws Exception {
		EndpointConfig cfg = EndpointConfig.of("127.0.0.1", port, TOKEN, "test-a").withLiveness(200, 600);
		endpoint = new Endpoint(cfg, SpecExamplesTest.SCHEMAS, Runnable::run, ActionHandler.NO_BODIES, Logger.getLogger("test"));
		endpoint.start();
		awaitListening();
	}

	private void awaitListening() throws Exception {
		for (int i = 0; i < 100; i++) {
			try (var probe = new java.net.Socket("127.0.0.1", port)) {
				return;
			} catch (java.io.IOException e) {
				Thread.sleep(50);
			}
		}
		fail("endpoint did not listen");
	}

	@AfterEach void stop() throws Exception {
		if (endpoint != null) endpoint.shutdown();
	}

	Client connect() throws Exception {
        if (endpoint == null) startDefault();
		Client c = new Client(port);
		assertTrue(c.connectBlocking(5, TimeUnit.SECONDS));
		return c;
	}

	Client ready() throws Exception {
		Client c = connect();
		JsonNode r = c.call(hello("h", "0.1", TOKEN));
		assertEquals("0.1", r.at("/result/version").asText(), r.toString());
		return c;
	}

    private String healthHello(String id) throws Exception {
        var request = JSON.readTree(hello(id, "0.1", TOKEN));
        ((ObjectNode) request.get("params")).putArray("capabilities").add("server.health");
        return request.toString();
    }

    private BlockingQueue<Runnable> startHealthEndpoint() throws Exception {
        EndpointConfig cfg = EndpointConfig.of("127.0.0.1", port, TOKEN, "health");
        BlockingQueue<Runnable> serverThread = new LinkedBlockingQueue<>();
        endpoint = new Endpoint(cfg, SpecExamplesTest.SCHEMAS, serverThread::add,
            ActionHandler.NO_BODIES, Logger.getLogger("health"));
        endpoint.enableServerHealth();
        endpoint.start();
        awaitListening();
        return serverThread;
    }

    @Test void legacyHelloOmitsHealthAndCannotEnableItOnRepeatedHello() throws Exception {
        var serverThread = startHealthEndpoint();
        Client c = connect();
        assertFalse(c.call(hello("h", "0.1", TOKEN)).get("result").has("capabilities"));
        Runnable activate = serverThread.poll(5, TimeUnit.SECONDS);
        assertNotNull(activate);
        activate.run();
        assertFalse(c.call(healthHello("repeat")).get("result").has("capabilities"));
        endpoint.serverHealth(12.5, 70, 1234);
        assertNull(c.in.poll(200, TimeUnit.MILLISECONDS));
        c.closeBlocking();
    }

    @Test void optionalServerHealthAdvertisedAndSequencedWithoutHelper() throws Exception {
        var serverThread = startHealthEndpoint();
        Client c = connect();
        var hello = c.call(healthHello("h"));
        assertEquals("server.health", hello.at("/result/capabilities/0").asText());
        assertEquals(List.of(), SpecExamplesTest.toRuntime(hello, "hello"));
        Runnable activate = serverThread.poll(5, TimeUnit.SECONDS);
        assertNotNull(activate);
        activate.run();
        endpoint.serverHealth(12.5, 70, 1234);
        var event = c.next();
        assertEquals(List.of(), SpecExamplesTest.toRuntime(event, null));
        assertEquals(1, event.at("/params/seq").asInt());
        assertEquals(70, event.at("/params/mspt").asDouble());
        assertFalse(event.get("params").has("body"));
        endpoint.serverHealth(19, 20, 1235);
        assertEquals(2, c.next().at("/params/seq").asInt());
        c.closeBlocking();
    }

    @Test void configuredLimitsAreEnforcedAcrossBodiesAndRepeatedHelloCannotResetThem() throws Exception {
        EndpointConfig cfg=EndpointConfig.of("127.0.0.1",port,TOKEN,"limited").withLimits(2,1,4096,3);
        endpoint=new Endpoint(cfg,SpecExamplesTest.SCHEMAS,Runnable::run,ActionHandler.NO_BODIES,Logger.getLogger("limits"));
        endpoint.start();awaitListening(); Client c=ready();
        String call="{\"jsonrpc\":\"2.0\",\"id\":\"%s\",\"method\":\"mc.stop\",\"params\":{\"body\":\"%s\",\"deadline_s\":10,\"args\":{}}}";
        assertEquals("unknown_body",c.call(call.formatted("1","h_a")).at("/result/code").asText());
        var refused=c.call(call.formatted("2","h_a")); assertEquals("rate_limited",refused.at("/result/code").asText());
        assertTrue(refused.at("/result/evidence/retry_after_ms").asInt()>0);
        var h=c.call(poseHello("again"));
        assertFalse(h.at("/result").has("extensions"));
        assertEquals(2,h.at("/result/limits/actions_per_s_connection").asInt());
        assertEquals(1,h.at("/result/limits/actions_per_s_body").asInt());
        assertEquals(4096,h.at("/result/limits/state_bytes_max").asInt()); assertEquals(3,h.at("/result/limits/state_per_s_max").asInt());
        assertEquals("unknown_body",c.call(call.formatted("3","h_b")).at("/result/code").asText());
        assertEquals("rate_limited",c.call(call.formatted("4","h_c")).at("/result/code").asText());
        assertEquals("rate_limited",c.call(call.formatted("5","h_a")).at("/result/code").asText());
        assertEquals(List.of(),SpecExamplesTest.toRuntime(refused,"mc.stop")); c.closeBlocking();
    }

	@Test void helloIsAnsweredWithVersionServerAndLimits() throws Exception {
		Client c = connect();
		JsonNode r = c.call(hello("hello-1", "0.1", TOKEN));
		assertEquals("hello-1", r.get("id").asText());
		assertEquals("test-a", r.at("/result/server").asText());
		assertEquals(60, r.at("/result/limits/deadline_s_max").asInt());
		assertEquals(List.of(), SpecExamplesTest.toRuntime(r, "hello"));
		assertTrue(endpoint.connected());
	}

	@Test void helloSessionNonceIsStableOnOneConnectionAndFreshOnReplacement() throws Exception {
        Client first=connect();
        JsonNode initial=first.call(hello("h1","0.1",TOKEN));
        String nonce=initial.at("/result/session").asText();
        assertEquals(nonce,java.util.UUID.fromString(nonce).toString());
        assertEquals(nonce,first.call(hello("h2","0.1",TOKEN)).at("/result/session").asText());
        Client replacement=connect();
        JsonNode next=replacement.call(hello("h3","0.1",TOKEN));
        assertNotEquals(nonce,next.at("/result/session").asText());
        assertEquals(List.of(),SpecExamplesTest.toRuntime(next,"hello"));
        replacement.closeBlocking();first.closeBlocking();
    }

    @Test void legacyAndOptedInConnectionsReceiveTheirOwnEventShapes() throws Exception {
        var legacy = new LinkedHashMap<String, ObjectNode>();
        var source = new LinkedHashMap<String, Map<String, Object>>();
        var pose = eventData("mc.heard.owner-snapshot").get("owner_snapshot");
        for (String method : List.of("mc.state", "mc.heard", "mc.clicked", "menu.chosen")) {
            ObjectNode baseline = eventData(method);
            legacy.put(method, baseline);
            ObjectNode enriched = baseline.deepCopy();
            if (method.equals("mc.state")) ((ObjectNode) enriched.get("owner")).set("snapshot", pose);
            else enriched.set("owner_snapshot", pose);
            source.put(method, JSON.convertValue(enriched, new TypeReference<>() {}));
        }

        var activations = new java.util.concurrent.atomic.AtomicInteger();
        var handler = new ActionHandler() {
            @Override public void handle(com.softmax.craftmax.adapter.core.Action action,
                    java.util.function.Consumer<com.softmax.craftmax.adapter.core.Result> done) {}
            @Override public void opened(Object session) {
                activations.incrementAndGet();
                publish(source);
            }
        };
        endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", port, TOKEN, "compat"),
                SpecExamplesTest.SCHEMAS, Runnable::run, handler, Logger.getLogger("compat"));
        endpoint.start();
        awaitListening();
        String plain = hello("plain", "0.1", TOKEN);
        String optIn = poseHello("opt-in");

        Client old = connect();
        JsonNode oldHello = old.call(plain);
        assertFalse(oldHello.at("/result").has("extensions"));
        assertEquals(List.of(), SpecExamplesTest.toRuntime(oldHello, "hello"));
        expectPoseEvents(old, legacy, null, 1);
        JsonNode repeat = old.call(optIn);
        assertEquals(oldHello.at("/result"), repeat.at("/result"));
        publish(source);
        expectPoseEvents(old, legacy, null, 5);
        assertEquals(1, activations.get());

        Client modern = connect();
        JsonNode negotiated = modern.call(optIn);
        assertEquals("owner_snapshot_v1", negotiated.at("/result/extensions/0").asText());
        assertEquals(List.of(), SpecExamplesTest.toRuntime(negotiated, "hello"));
        expectPoseEvents(modern, legacy, pose, 1);
        assertEquals(4003, old.closed.get(5, TimeUnit.SECONDS));

        assertEquals(negotiated.at("/result"), modern.call(plain).at("/result"));
        publish(source);
        expectPoseEvents(modern, legacy, pose, 5);
        assertEquals(2, activations.get());

        Client nextLegacy = connect();
        assertFalse(nextLegacy.call(plain).at("/result").has("extensions"));
        expectPoseEvents(nextLegacy, legacy, null, 1);
        // Suppression must happen BEFORE sequence allocation, or the next legal
        // event disconnects a strict legacy connector on a sequence gap.
        endpoint.event("mc.heard", "h_test", JSON.convertValue(eventData("mc.heard.owner-flight"), new TypeReference<Map<String,Object>>() {}));
        publish(source);
        expectPoseEvents(nextLegacy, legacy, null, 5);
        nextLegacy.closeBlocking();
    }

    @Test void worldIdentityRequiresExplicitNegotiationAndDoesNotMutateSource() throws Exception {
        Client legacy = connect(); legacy.call(poseHello("old"));
        var data = Map.<String,Object>of("world_id","00000000-0000-0000-0000-000000000001");
        endpoint.event("mc.state","h_test",data);
        assertFalse(legacy.next().at("/params/data").has("world_id"));
        Client modern = connect();
        var request = (ObjectNode)JSON.readTree(poseHello("new"));
        ((com.fasterxml.jackson.databind.node.ArrayNode)request.at("/params/extensions")).add("world_identity_v1");
        var response = modern.call(JSON.writeValueAsString(request));
        assertEquals("world_identity_v1",response.at("/result/extensions/1").asText());
        endpoint.event("mc.state","h_test",data);
        assertEquals(data.get("world_id"),modern.next().at("/params/data/world_id").asText());
        assertTrue(data.containsKey("world_id"));
        modern.closeBlocking(); legacy.closeBlocking();
    }

    private static ObjectNode eventData(String fixture) throws Exception {
        return (ObjectNode) JSON.readTree(SpecExamplesTest.SPEC.resolve(
                "examples/valid/event." + fixture + ".json").toFile()).at("/message/params/data");
    }

    private void publish(Map<String, Map<String, Object>> source) {
        source.forEach((method, data) -> endpoint.event(method, "h_test", data));
    }

    private static void expectPoseEvents(Client client, Map<String, ObjectNode> legacy, JsonNode pose,
                                         int firstSeq) throws Exception {
        int seq = firstSeq;
        for (var entry : legacy.entrySet()) {
            String method = entry.getKey();
            JsonNode frame = client.next();
            assertEquals(method, frame.path("method").asText());
            assertEquals(seq++, frame.at("/params/seq").asInt());
            assertEquals(List.of(), SpecExamplesTest.toRuntime(frame, null));
            // Exact legacy fixture payloads also reject keys absent from the older strict schema.
            ObjectNode expected = entry.getValue().deepCopy();
            if (pose != null) {
                if (method.equals("mc.state")) ((ObjectNode) expected.get("owner")).set("snapshot", pose);
                else expected.set("owner_snapshot", pose);
            }
            assertEquals(expected, frame.at("/params/data"));
        }
    }

	@Test void aBadTokenIsRefusedAndClosed4001() throws Exception {
		Client c = connect();
		JsonNode r = c.call(hello("h", "0.1", "nope"));
		assertEquals(-32001, r.at("/error/code").asInt());
		assertEquals("unauthorized", r.at("/error/data/code").asText());
		assertEquals(4001, c.closed.get(5, TimeUnit.SECONDS));
	}

	@Test void aWrongVersionIsRefusedAndClosed4002() throws Exception {
		Client c = connect();
		JsonNode r = c.call(hello("h", "9.9", TOKEN));
		assertEquals("unsupported_version", r.at("/error/data/code").asText());
		assertEquals(4002, c.closed.get(5, TimeUnit.SECONDS));
	}

	@Test void aRequestBeforeHelloIsBadMessageAndTheConnectionStaysOpen() throws Exception {
		Client c = connect();
		JsonNode r = c.call("{\"jsonrpc\":\"2.0\",\"id\":\"a-1\",\"method\":\"mc.stop\",\"params\":{\"body\":\"h_1\",\"deadline_s\":5,\"args\":{}}}");
		assertEquals("bad_message", r.at("/error/data/code").asText());
		assertEquals("a-1", r.get("id").asText());
		JsonNode u = c.call("{\"jsonrpc\":\"2.0\",\"id\":\"a-2\",\"method\":\"mc.dance\",\"params\":{}}");
		assertEquals("bad_message", u.at("/error/data/code").asText());
		assertEquals("0.1", c.call(hello("h", "0.1", TOKEN)).at("/result/version").asText());
	}

	@Test void protocolErrorsKeepTheConnectionOpen() throws Exception {
		Client c = ready();
		JsonNode p = c.call("this is not json");
		assertEquals(-32700, p.at("/error/code").asInt());
		assertTrue(p.get("id").isNull());
		assertEquals("unknown_op", c.call("{\"jsonrpc\":\"2.0\",\"id\":\"a-2\",\"method\":\"mc.dance\",\"params\":{}}").at("/error/data/code").asText());
		assertEquals("bad_args", c.call("{\"jsonrpc\":\"2.0\",\"id\":\"a-3\",\"method\":\"mc.stop\",\"params\":{\"body\":\"h_1\",\"deadline_s\":5,\"args\":{\"x\":1}}}").at("/error/data/code").asText());
		assertEquals("bad_message", c.call("[]").at("/error/data/code").asText());
		c.send(new byte[] {1, 2, 3});
		assertEquals("bad_message", c.next().at("/error/data/code").asText());
		assertTrue(c.isOpen());
		assertFalse(c.closed.isDone());
	}

	@Test void aResentIdGetsTheStoredResult() throws Exception {
		Client c = ready();
		String act = "{\"jsonrpc\":\"2.0\",\"id\":\"a-41\",\"method\":\"mc.stop\",\"params\":{\"body\":\"h_nobody\",\"deadline_s\":5,\"args\":{}}}";
		JsonNode first = c.call(act);
		assertEquals("rejected", first.at("/result/status").asText());
		assertEquals("unknown_body", first.at("/result/code").asText());
		assertEquals(List.of(), SpecExamplesTest.toRuntime(first, "mc.stop"));
		assertEquals(first, c.call(act));
	}

	@Test void aSecondHelloReplacesTheFirstWith4003() throws Exception {
		Client a = ready();
		Client b = ready();
		assertEquals(4003, a.closed.get(5, TimeUnit.SECONDS));
		assertTrue(b.isOpen());
		assertTrue(endpoint.connected());
	}

    @Test void closingPeerCannotDispatchQueuedOwnerQueryBeforeCloseCallback() throws Exception {
        var queue=new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        endpoint=new Endpoint(EndpointConfig.of("127.0.0.1",port,TOKEN,"test-a"),SpecExamplesTest.SCHEMAS,queue::add,
            (a,done)->calls.incrementAndGet(),Logger.getLogger("test"));
        endpoint.start();awaitListening();
        var ws=org.mockito.Mockito.mock(org.java_websocket.WebSocket.class);
        var attachment=new java.util.concurrent.atomic.AtomicReference<Object>();
        org.mockito.Mockito.doAnswer(c->{attachment.set(c.getArgument(0));return null;}).when(ws).setAttachment(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.when(ws.getAttachment()).thenAnswer(c->attachment.get());
        org.mockito.Mockito.when(ws.isOpen()).thenReturn(true);
        endpoint.onOpen(ws,null);endpoint.onMessage(ws,poseHello("owner-hello"));
        Runnable activate=queue.poll(5,TimeUnit.SECONDS);assertNotNull(activate);activate.run();
        String query="{\"jsonrpc\":\"2.0\",\"id\":\"pose-1\",\"method\":\"mc.query\",\"params\":{\"body\":\"h_test\",\"deadline_s\":5,\"args\":{\"what\":\"owner\"}}}";
        endpoint.onMessage(ws,query);Runnable dispatch=queue.poll(5,TimeUnit.SECONDS);assertNotNull(dispatch);
        // Deliberately do not invoke onClose: active/publishing still hold this peer.
        org.mockito.Mockito.when(ws.isOpen()).thenReturn(false);dispatch.run();assertEquals(0,calls.get());
        org.mockito.Mockito.when(ws.isOpen()).thenReturn(true);endpoint.onMessage(ws,query);
        dispatch=queue.poll(5,TimeUnit.SECONDS);assertNotNull(dispatch);dispatch.run();assertEquals(1,calls.get());
    }

    @Test void replacementFencesOldEventsUntilServerThreadActivationAndLateClose() throws Exception {
        // This test owns its controlled-executor endpoint from the start (no unused default server).
        var queue = new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        var owner = new java.util.concurrent.atomic.AtomicReference<Object>();
        ActionHandler handler = new ActionHandler() {
            public void handle(com.softmax.craftmax.adapter.core.Action a,
                    java.util.function.Consumer<com.softmax.craftmax.adapter.core.Result> done) {}
            public void opened(Object c) {
                owner.set(c);
                endpoint.event("body.appeared", "h_test", java.util.Map.of(
                    "kind", "allay", "name", "[AI] Pip", "pos", java.util.Map.of("x",0,"y",80,"z",0),
                    "owner", java.util.Map.of("player","p_test","data_class","minor"),
                    "capabilities", java.util.Map.of("moves","fly","inventory_stacks",1,"ops",List.of("mc.stop"),"handoff",false,"data_class",true)));
            }
            public void closed(Object c) { owner.compareAndSet(c, null); }
        };
        endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", port, TOKEN, "test-a"),
            SpecExamplesTest.SCHEMAS, queue::add, handler, Logger.getLogger("test"));
        endpoint.start();
        // start() binds asynchronously; the restarted endpoint needs the same readiness wait.
        awaitListening();
        Client a = ready();
        Runnable activateA = queue.poll(5, TimeUnit.SECONDS); assertNotNull(activateA); activateA.run();
        assertEquals("body.appeared",a.next().path("method").asText());
        Object old = owner.get();
        assertTrue(endpoint.connected(old));
        assertFalse(endpoint.connected(new Object()));
        Client b = ready();
        // Transport custody changes before the queued server-thread cancellation.
        assertFalse(endpoint.connected(old));
        // A tick from the old task during the network/server-thread gap must not leak to b.
        endpoint.event("mc.stuck", "h_test", java.util.Map.of("task","old-task","pos",java.util.Map.of("x",0,"y",80,"z",0),"reason","blocked"));
        assertNull(b.in.poll(100,TimeUnit.MILLISECONDS));
        assertEquals(4003,a.closed.get(5,TimeUnit.SECONDS));
        // Run the queued transition and any delayed close. The close identity must not clear b.
        Runnable work;
        while ((work=queue.poll(200,TimeUnit.MILLISECONDS)) != null) work.run();
        JsonNode appeared=b.next();
        assertEquals("body.appeared",appeared.path("method").asText());
        assertEquals(1,appeared.at("/params/seq").asInt());
        assertNotNull(owner.get()); assertNotSame(old,owner.get());
        endpoint.event("body.gone","h_test",java.util.Map.of("reason","removed"));
        assertEquals(2,b.next().at("/params/seq").asInt());
        assertNull(b.in.poll(100,TimeUnit.MILLISECONDS));
    }

	@Test void aSilentConnectionIsDropped() throws Exception {
		Client quiet = ready();
		quiet.answerPings = false;
		Client chatty = connect();
		int code = quiet.closed.get(5, TimeUnit.SECONDS);
		assertNotEquals(1000, code);
		assertTrue(chatty.isOpen(), "a peer that answers pings stays");
	}
}
