package com.softmax.craftmax.adapter.wire;

import java.util.List;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OutboxTest {
    @Test void queuedCloseUnwindsBlockedSendWithoutBlockingCaller() throws Exception {
        var sending = new CountDownLatch(1);
        var closed = new CountDownLatch(1);
        Peer peer = new Peer() {
            public boolean isOpen() { return closed.getCount() != 0; }
            public void send(String text) {
                sending.countDown();
                try { closed.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            public void close(int code, String reason) { assertEquals(4003, code); closed.countDown(); }
            public void ping() {}
        };
        var out = new Outbox(peer, 4, t -> {});
        Thread writer = Thread.ofVirtual().start(out);
        try {
            assertTrue(out.send("last"));
            assertTrue(sending.await(1, TimeUnit.SECONDS));
            long start = System.nanoTime();
            out.close(4003, "replaced");
            assertTrue(System.nanoTime() - start < TimeUnit.MILLISECONDS.toNanos(100));
            assertTrue(closed.await(1, TimeUnit.SECONDS), "queued close must not depend on blocked send returning");
            writer.join(500);
            assertFalse(writer.isAlive());
        } finally { closed.countDown(); out.stop(); writer.join(500); }
    }

    @Test void healthyDrainPreservesFinalMessagesAndClosesOnlyOnce() throws Exception {
        var delivered = new CopyOnWriteArrayList<String>();
        var closed = new CountDownLatch(1);
        Peer peer = new Peer() {
            public boolean isOpen() { return true; }
            public void send(String text) { delivered.add(text); }
            public void close(int code, String reason) { delivered.add("close:" + code); closed.countDown(); }
            public void ping() {}
        };
        var out = new Outbox(peer, 4, t -> {});
        out.send("first"); out.send("final"); out.close(4001, "unauthorized");
        Thread writer = Thread.ofVirtual().start(out);
        assertTrue(closed.await(1, TimeUnit.SECONDS));
        writer.join(500);
        Thread.sleep(300);
        assertEquals(List.of("first", "final", "close:4001"), delivered);
    }
}
