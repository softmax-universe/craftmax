package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.api.Timeout;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Logger;
import com.softmax.craftmax.adapter.core.*;

class TokenFileTest {
    @TempDir Path dir;
    void put(Path p, String text) throws Exception {
        Files.writeString(p, text);
        Files.setPosixFilePermissions(p, PosixFilePermissions.fromString("rw-------"));
    }
    @Test void overlapRevokeAndMalformedFilesFailClosed() throws Exception {
        Path p = dir.resolve("tokens"); var verifier = new TokenFile(p);
        assertFalse(verifier.test("old")); put(p, "old\n");
        assertTrue(verifier.test("old")); assertFalse(verifier.test("new"));
        put(p, "old\nnew\n"); assertTrue(verifier.test("old")); assertTrue(verifier.test("new"));
        put(p, "new\n"); assertFalse(verifier.test("old")); assertTrue(verifier.test("new"));
        for (String bad : List.of("", "old\nnew\nthird\n", "old\nold\n", "has space\n")) {
            put(p, bad); assertFalse(verifier.test("old")); assertFalse(verifier.test("new"));
        }
        put(p, "old\n"); Files.setPosixFilePermissions(p, PosixFilePermissions.fromString("rw-r--r--"));
        assertFalse(verifier.test("old"));
        Path link = dir.resolve("link"); Files.createSymbolicLink(link, p);
        assertFalse(new TokenFile(link).test("old"));
    }

    @Test @Timeout(60) void actualConnectorDiscoversDrainsAndRotatesAgainstLiveJavaEndpoint() throws Exception {
        int port; try (var s = new ServerSocket(0)) { port = s.getLocalPort(); }
        Path ring = dir.resolve("ring"); put(ring, "fixture-old\n");
        var changed = new AtomicInteger();
        var releaseTimeouts = new AtomicInteger();
        var server = Executors.newSingleThreadScheduledExecutor();
        var ref = new AtomicReference<Endpoint>();
        var handler = new ActionHandler() {
            public void opened(Object session) {
                try {
                    var json = new com.fasterxml.jackson.databind.ObjectMapper();
                    var node = json.readTree(Files.readString(Path.of("../spec/v0.1/examples/valid/event.body.appeared.json")));
                    Map<String,Object> data = json.convertValue(node.path("message").path("params").path("data"), Map.class);
                    ref.get().event("body.appeared", "h_00000001", data);
                } catch (Exception e) { throw new RuntimeException(e); }
            }
            public void handle(Action action, java.util.function.Consumer<Result> done) {
                int request = changed.incrementAndGet();
                Runnable complete = () -> {
                    Map<String,Object> evidence = new HashMap<>(); evidence.put("cancelled", null);
                    done.accept(new Result("done", "stopped", "", evidence));
                };
                // Keep the rotation/drain request in flight until Node observes
                // the flag. An 80ms completion window is not a synchronization barrier.
                String gate = request == 11 ? "rotate-release" : request == 22 ? "drain-release" : null;
                if (gate == null) server.schedule(complete, 80, TimeUnit.MILLISECONDS);
                else {
                    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                    server.execute(new Runnable() {
                        public void run() {
                            if (Files.exists(dir.resolve(gate))) complete.run();
                            else if (System.nanoTime() >= deadline) {
                                releaseTimeouts.incrementAndGet(); complete.run();
                            } else server.schedule(this, 5, TimeUnit.MILLISECONDS);
                        }
                    });
                }
            }
        };
        var e = new Endpoint(EndpointConfig.of("127.0.0.1", port, "unused", "mesh-java"), Schemas.load(), server, handler, Logger.getLogger("mesh-java"));
        ref.set(e); e.tokenVerifier(new TokenFile(ring)); Process node = null;
        try {
            e.start();
            boolean ready = false;
            for (int i=0;i<100;i++) { try (var s=new Socket("127.0.0.1", port)) {ready=true;break;} catch(java.io.IOException ignored) {Thread.sleep(25);} }
            assertTrue(ready);
            Path root = Path.of("..").toAbsolutePath().normalize();
            node = new ProcessBuilder("node", root.resolve("connector/test-support/mesh-java.mjs").toString(), "ws://127.0.0.1:"+port, dir.toString())
                .directory(root.toFile()).redirectErrorStream(true).start();
            assertTrue(node.waitFor(40, TimeUnit.SECONDS), "mesh integration timed out");
            String output = new String(node.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            System.out.println(output); assertEquals(0, node.exitValue(), output);
            assertEquals(0, releaseTimeouts.get(), "Node must acknowledge both observed flags before release");
            assertEquals(23, changed.get(), "every admitted request applied exactly once");
        } finally { if (node != null && node.isAlive()) node.destroyForcibly(); e.shutdown(); server.shutdownNow(); }
    }
}
