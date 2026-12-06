package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.ArrayList;
import java.util.logging.*;
import org.junit.jupiter.api.Test;

class CloseDiagnosticTest {
    @Test void optInOnlyAndSingleLineConnectionIdentity() {
        String old = System.getProperty("craftmax.closeDiagnostic");
        Logger logger = Logger.getLogger("craftmax-close");
        var messages = new ArrayList<String>();
        Handler handler = new Handler() {
            public void publish(LogRecord record) { messages.add(record.getMessage()); }
            public void flush() {}
            public void close() {}
        };
        logger.addHandler(handler);
        Object connection = new Object();
        try {
            System.clearProperty("craftmax.closeDiagnostic");
            CloseDiagnostic.record("java-closed", connection, "code=1000");
            assertTrue(messages.isEmpty());
            System.setProperty("craftmax.closeDiagnostic", "true");
            CloseDiagnostic.record("java-closed", connection, "code=1000\nforged");
            assertEquals(1, messages.size());
            assertTrue(messages.getFirst().contains("connection=" + System.identityHashCode(connection)));
            assertTrue(messages.getFirst().contains("event=java-closed"));
            assertFalse(messages.getFirst().contains("\n"));
        } finally {
            logger.removeHandler(handler);
            if (old == null) System.clearProperty("craftmax.closeDiagnostic");
            else System.setProperty("craftmax.closeDiagnostic", old);
        }
    }
}
