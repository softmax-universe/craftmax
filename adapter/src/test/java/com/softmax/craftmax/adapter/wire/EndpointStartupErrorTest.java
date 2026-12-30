package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

import com.softmax.craftmax.adapter.core.ActionHandler;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.java_websocket.WebSocket;
import org.junit.jupiter.api.Test;

class EndpointStartupErrorTest {
    private static final String TOKEN = "startup-test-secret-not-for-logs";

    private static final class Logs extends Handler {
        final LinkedBlockingQueue<LogRecord> records = new LinkedBlockingQueue<>();
        final Logger logger = Logger.getAnonymousLogger();
        Logs() {
            logger.setUseParentHandlers(false);
            logger.addHandler(this);
        }
        @Override public void publish(LogRecord record) { records.add(record); }
        @Override public void flush() {}
        @Override public void close() {}
        LogRecord next() throws InterruptedException {
            LogRecord record = records.poll(5, TimeUnit.SECONDS);
            assertNotNull(record, "endpoint did not log within five seconds");
            assertFalse(record.getMessage().contains(TOKEN), "credential leaked into log");
            return record;
        }
        Endpoint endpoint(int port) {
            return new Endpoint(EndpointConfig.of("127.0.0.1", port, TOKEN, "startup"),
                SpecExamplesTest.SCHEMAS, Runnable::run, ActionHandler.NO_BODIES, logger);
        }
    }

    @Test void occupiedPortReportsSevereStartupFailure() throws Exception {
        var logs = new Logs();
        try (var occupied = new ServerSocket()) {
            occupied.bind(new InetSocketAddress("127.0.0.1", 0));
            int port = occupied.getLocalPort();
            Endpoint endpoint = logs.endpoint(port);
            try {
                endpoint.start();
                LogRecord record = logs.next();
                assertEquals(Level.SEVERE, record.getLevel());
                assertTrue(record.getMessage().contains("cannot listen"));
                assertTrue(record.getMessage().contains("127.0.0.1:" + port));
                assertTrue(record.getMessage().contains("bind"));
                assertTrue(record.getMessage().contains("port"));
                assertTrue(record.getMessage().contains("config.yml"));
                assertInstanceOf(BindException.class, record.getThrown());
            } finally {
                endpoint.shutdown();
            }
            assertTrue(logs.records.stream().noneMatch(r -> r.getMessage().startsWith("endpoint listening")));
        }
    }

    @Test void connectionErrorBeforeListeningStaysWarning() throws Exception {
        var logs = new Logs();
        Endpoint endpoint = logs.endpoint(0);
        var cause = new IllegalStateException("connection failure");
        try {
            endpoint.onError(mock(WebSocket.class), cause);
            LogRecord record = logs.next();
            assertEquals(Level.WARNING, record.getLevel());
            assertEquals("endpoint transport error", record.getMessage());
            assertSame(cause, record.getThrown());
        } finally {
            endpoint.shutdown();
        }
    }

    @Test void serverErrorAfterListeningStaysWarning() throws Exception {
        var logs = new Logs();
        Endpoint endpoint = logs.endpoint(0);
        var cause = new IllegalStateException("later server failure");
        try {
            endpoint.start();
            assertTrue(logs.next().getMessage().startsWith("endpoint listening"));
            endpoint.onError(null, cause);
            LogRecord record = logs.next();
            assertEquals(Level.WARNING, record.getLevel());
            assertEquals("endpoint transport error", record.getMessage());
            assertSame(cause, record.getThrown());
        } finally {
            endpoint.shutdown();
        }
    }
}
