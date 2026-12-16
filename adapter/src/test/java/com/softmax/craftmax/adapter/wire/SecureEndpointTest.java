package com.softmax.craftmax.adapter.wire;

import com.softmax.craftmax.adapter.core.ActionHandler;
import java.nio.file.*;
import java.util.concurrent.*;
import java.util.logging.Logger;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

class SecureEndpointTest {
    static Path root, fixture;
    @BeforeAll static void certificates() throws Exception {
        root = Path.of("..").toAbsolutePath().normalize();
        fixture = Path.of("build/tls-fixture").toAbsolutePath();
        Process p = new ProcessBuilder("bash", root.resolve("demo/certs.sh").toString(), fixture.toString())
            .inheritIO().start();
        assertTrue(p.waitFor(30, TimeUnit.SECONDS)); assertEquals(0, p.exitValue());
    }
    @Test void tlsControlExamplesUseThePackagedSchema() throws Exception {
        var schemas = Schemas.load();
        var json = new com.fasterxml.jackson.databind.ObjectMapper();
        var examples = json.readTree(root.resolve("spec/v0.1/transport/examples.json").toFile());
        for (var message : examples.path("valid")) assertTrue(schemas.validate("transport/control.json", message).isEmpty());
        for (var message : examples.path("invalid")) assertFalse(schemas.validate("transport/control.json", message).isEmpty());
    }
    @Test void tlsLinesUseNoDelayAndPreserveUtf8Delimiters() throws Exception {
        var context=TlsConfig.load(fixture.resolve("server.p12"),fixture.resolve("password"),fixture.resolve("trust.p12"));
        var listener=new TlsListener(context,"127.0.0.1",0,false,new Codec(Schemas.load()),new TlsListener.Events(){
            public Object opened(Peer peer){return peer;}
            public void message(Object state,String text){((Peer)state).send(text);}
            public void closed(Object state,int code){}
            public void pong(Object state){}
        });
        listener.start();
        try(var socket=(javax.net.ssl.SSLSocket)context.getSocketFactory().createSocket("127.0.0.1",listener.port())){
            socket.setSoTimeout(2000);socket.startHandshake();
            var reader=new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream(),java.nio.charset.StandardCharsets.UTF_8));
            for(int i=0;i<20;i++){
                String text="{\"id\":"+i+",\"text\":\"dirt → 土\"}";
                socket.getOutputStream().write((text+"\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                socket.getOutputStream().flush();assertEquals(text,reader.readLine());
            }
            var transports=(java.util.Set<?>)field(listener,"sockets");
            assertEquals(1,transports.size());
            assertTrue(((java.net.Socket)transports.iterator().next()).getTcpNoDelay(),
                "interactive TLS replies must not wait for Nagle/delayed ACKs");
        }finally{listener.close();}
    }
    @Test void slowTlsReaderCannotBlockCloseOrLivenessCaller() throws Exception {
        var context = TlsConfig.load(fixture.resolve("server.p12"), fixture.resolve("password"), fixture.resolve("trust.p12"));
        var accepted = new CompletableFuture<Peer>();
        var listener = new TlsListener(context, "127.0.0.1", 0, false, new Codec(Schemas.load()), new TlsListener.Events() {
            public Object opened(Peer peer) { accepted.complete(peer); return true; }
            public void message(Object state, String text) {}
            public void closed(Object state, int code) {}
            public void pong(Object state) {}
        });
        listener.start();
        try (var socket = (javax.net.ssl.SSLSocket)context.getSocketFactory().createSocket("127.0.0.1", listener.port())) {
            socket.startHandshake();
            Peer peer = accepted.get(5, TimeUnit.SECONDS);
            var done = new CompletableFuture<Boolean>();
            Thread.ofVirtual().start(() -> {
                try { for (int i=0;i<4096;i++) peer.send("x".repeat(65536)); done.complete(true); }
                catch (Throwable e) { done.completeExceptionally(e); }
            });
            Thread.sleep(200);
            assertFalse(done.isDone(), "the test must actually backpressure the socket writer");
            long started = System.nanoTime();
            peer.ping(); peer.close(1013, "slow reader");
            assertTrue(System.nanoTime()-started < TimeUnit.MILLISECONDS.toNanos(500), "close/ping caller must not block");
            assertTrue(done.get(5, TimeUnit.SECONDS), "forced close must unwind blocked writer");
        } finally { listener.close(); }
    }
    // Inspect transport ownership only; replacement and pong traffic still travel over real TLS.
    private static Object field(Object target, String name) throws Exception {
        var f = target.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(target);
    }
    @Test void queuedTlsReplacementClosesBlockedWriterDespiteContinuedPongs() throws Exception {
        var context = TlsConfig.load(fixture.resolve("server.p12"), fixture.resolve("password"), fixture.resolve("trust.p12"));
        // Silence must not race TLS setup/scheduling or supply the replacement's teardown.
        // Keep frequent pings, but put silence well beyond the unchanged 1.5s close deadline.
        var endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", 0, "fixture-token", "replacement").withLiveness(20, 10_000),
            Schemas.load(), Runnable::run, ActionHandler.NO_BODIES, Logger.getLogger("tls-replacement"));
        endpoint.secure(context, true, false);
        endpoint.start();
        try (var old = (javax.net.ssl.SSLSocket)context.getSocketFactory().createSocket()) {
            // Set the receive window before connect, not after TCP window scaling is negotiated.
            old.setReceiveBufferSize(1024);
            old.connect(new java.net.InetSocketAddress("127.0.0.1", endpoint.getPort()));
            old.setSoTimeout(2000);
            old.startHandshake();
            var oldOutput = old.getOutputStream();
            oldOutput.write((EndpointTest.hello("old", "0.1", "fixture-token") + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            oldOutput.flush();
            var reader = new java.io.BufferedReader(new java.io.InputStreamReader(old.getInputStream(), java.nio.charset.StandardCharsets.UTF_8));
            String line;
            do { line = reader.readLine(); assertNotNull(line); } while (!line.contains("\"id\":\"old\""));
            Object conn = ((java.util.concurrent.atomic.AtomicReference<?>)field(endpoint, "active")).get();
            var out = (Outbox)field(conn, "out");
            var peer = (Peer)field(conn, "ws");
            var queue = (java.util.concurrent.BlockingQueue<?>)field(out, "queue");
            var lock = (java.util.concurrent.locks.ReentrantLock)field(peer, "writeLock");
            // Bound the real kernel send buffer too: a 50ms scheduling delay must not
            // masquerade as backpressure while megabytes still fit in the TCP buffer.
            var transports = (java.util.Set<?>)field(field(endpoint, "tlsListener"), "sockets");
            assertEquals(1, transports.size());
            ((java.net.Socket)transports.iterator().next()).setSendBufferSize(1024);
            var pongs = new java.util.concurrent.atomic.AtomicInteger();
            Thread pongWriter = Thread.ofVirtual().start(() -> {
                try {
                    while (!Thread.currentThread().isInterrupted()) {
                        oldOutput.write((TlsListener.PONG + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        oldOutput.flush(); pongs.incrementAndGet(); Thread.sleep(10);
                    }
                } catch (Exception expectedOnClose) {}
            });
            try {
                // Keep at most one queued data frame: queue overflow must NOT perform the close for us.
                String large = "{\"padding\":\"" + "x".repeat(65000) + "\"}";
                boolean blocked = false;
                for (int i = 0; i < 4096 && !blocked; i++) {
                    assertTrue(out.send(large), "must not overflow");
                    long until = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(50);
                    while (!queue.isEmpty() && System.nanoTime() < until) Thread.sleep(1);
                    blocked = !queue.isEmpty();
                }
                assertTrue(blocked && lock.isLocked(), "must really block the encrypted writer, not only fill the queue");
                int before = pongs.get();
                long seen = (long)field(conn, "lastSeen");
                // Client flushes are not receipts. Await server-observed progress while stalled,
                // rather than assuming the TLS reader ran during a fixed 250ms sleep.
                long pongDeadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (((long)field(conn, "lastSeen") <= seen || pongs.get() <= before + 5)
                        && peer.isOpen() && System.nanoTime() < pongDeadline) Thread.sleep(5);
                assertTrue(pongs.get() > before + 5);
                assertTrue((long)field(conn, "lastSeen") > seen, "valid unsolicited pongs refresh actual endpoint liveness");
                assertTrue(peer.isOpen(), "silence timeout must not supply teardown");
                for (int i = 0; i < 100; i++) peer.ping();
                long pingDeadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (!lock.hasQueuedThreads() && peer.isOpen() && System.nanoTime() < pingDeadline) Thread.sleep(1);
                // Before replacement, only the outbox data writer and the single pending ping
                // may contend. A silence/close writer would invalidate that queue census.
                assertTrue(peer.isOpen() && !(boolean)field(out, "closing"), "no close writer before replacement");
                int pingWaiters = lock.getQueueLength();
                assertTrue(pingWaiters >= 1, "must exercise a writer waiting behind the stalled TLS write");
                try (var replacement = (javax.net.ssl.SSLSocket)context.getSocketFactory().createSocket("127.0.0.1", endpoint.getPort())) {
                    replacement.setSoTimeout(2000); replacement.startHandshake();
                    long start = System.nanoTime();
                    replacement.getOutputStream().write((EndpointTest.hello("new", "0.1", "fixture-token") + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    replacement.getOutputStream().flush();
                    var next = new java.io.BufferedReader(new java.io.InputStreamReader(replacement.getInputStream(), java.nio.charset.StandardCharsets.UTF_8));
                    do { line = next.readLine(); assertNotNull(line); } while (!line.contains("\"id\":\"new\""));
                    assertTrue(System.nanoTime() - start < TimeUnit.SECONDS.toNanos(1), "replacement/server caller must remain responsive");
                    long until = start + TimeUnit.MILLISECONDS.toNanos(1500);
                    var peers = (java.util.Set<?>)field(endpoint, "peers");
                    while ((peers.contains(conn) || lock.isLocked() || lock.hasQueuedThreads()) && System.nanoTime() < until) {
                        replacement.getOutputStream().write((TlsListener.PONG + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        replacement.getOutputStream().flush(); Thread.sleep(5);
                    }
                    System.out.println("TLS replacement: pingWaiters=" + pingWaiters + " oldRetained=" + peers.contains(conn)
                        + " elapsedMs=" + TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
                    assertAll(
                        () -> assertTrue(pingWaiters <= 1, "only one ping writer may wait behind blocked data"),
                        () -> assertFalse(peers.contains(conn), "queued replacement must close old transport despite ongoing pongs"),
                        () -> assertFalse(lock.isLocked(), "blocked data and ping writers must unwind"),
                        () -> assertEquals(0, lock.getQueueLength()),
                        () -> assertTrue(endpoint.connected(), "old close must not clear replacement"));
                }
            } finally { pongWriter.interrupt(); old.close(); pongWriter.join(1000); }
        } finally { endpoint.shutdown(); }
    }
    @Test void maximumAreaReceiptsReachSdkOverTlsAndWebSocket() throws Exception {
        // Conservative schema worst case: both resource IDs at their 128-character
        // bound, signed extreme coordinates, full changed/skipped arrays and note.
        String from = "fixture:" + "a".repeat(120), to = "fixture:" + "b".repeat(120);
        var changed = new java.util.ArrayList<Object>();
        var skipped = new java.util.ArrayList<Object>();
        for (int i = 0; i < 2000; i++) {
            var pos = java.util.Map.of("x", -30000000 + i, "y", -2048, "z", -30000000);
            changed.add(java.util.Map.of("pos", pos, "from", from, "to", to));
            skipped.add(java.util.Map.of("pos", pos, "code", "not_in_claim"));
        }
        ActionHandler handler = (a, done) -> done.accept(new com.softmax.craftmax.adapter.core.Result(
            "done", "area_filled", "界".repeat(1000), java.util.Map.of(
                "changed", a.id().equals("changed") ? changed : java.util.List.of(),
                "skipped", a.id().equals("skipped") ? skipped : java.util.List.of(),
                "completed", a.id().equals("changed") ? 2000 : 0)));
        assertThrows(IllegalArgumentException.class, () -> EndpointConfig.of("127.0.0.1", 0,
            "fixture-token", "secure-test").withLimits(40, 10, 65537, 20));
        for (String scheme : new String[]{"tls", "ws", "wss"}) {
            var endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", 0, "fixture-token", "secure-test"),
                Schemas.load(), Runnable::run, handler, Logger.getLogger("receipt-test"));
            if (!scheme.equals("ws")) endpoint.secure(TlsConfig.load(fixture.resolve("server.p12"), fixture.resolve("password"),
                fixture.resolve("trust.p12")), scheme.equals("tls"), false);
            endpoint.start();
            try {
                long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (endpoint.getPort() == 0 && System.nanoTime() < until) Thread.sleep(10);
                var node = new ProcessBuilder("node", root.resolve("driver/test-support/large-receipt.mjs").toString(),
                    scheme + "://127.0.0.1:" + endpoint.getPort(), fixture.toString())
                    .inheritIO().start();
                if (!node.waitFor(30, TimeUnit.SECONDS)) { node.destroyForcibly(); fail("receipt SDK test timed out"); }
                assertEquals(0, node.exitValue(), "maximum receipt delivery " + scheme);
            } finally { endpoint.shutdown(); }
        }
    }

    @Test void tokenAndMutualTlsOverBothEncryptedTransports() throws Exception {
        for (boolean raw : new boolean[]{false, true}) for (boolean mutual : new boolean[]{false, true}) {
            var endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", 0, "fixture-token", "secure-test"),
                Schemas.load(), Runnable::run, ActionHandler.NO_BODIES, Logger.getLogger("tls-test"));
            endpoint.secure(TlsConfig.load(fixture.resolve("server.p12"), fixture.resolve("password"), fixture.resolve("trust.p12")), raw, mutual);
            endpoint.start();
            try {
                long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (endpoint.getPort() == 0 && System.nanoTime() < until) Thread.sleep(10);
                var node = new ProcessBuilder("node", root.resolve("driver/test-support/secure-endpoint.mjs").toString(),
                    (raw ? "tls" : "wss") + "://127.0.0.1:" + endpoint.getPort(), fixture.toString(), mutual ? "mtls" : "token")
                    .inheritIO().start();
                if (!node.waitFor(30, TimeUnit.SECONDS)) { node.destroyForcibly(); fail("secure endpoint Node test timed out"); }
                assertEquals(0, node.exitValue(), "secure endpoint test " + raw + "/" + mutual);
            } finally { endpoint.shutdown(); }
        }
    }
}
