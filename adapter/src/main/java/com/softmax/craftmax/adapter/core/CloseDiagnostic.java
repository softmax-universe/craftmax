package com.softmax.craftmax.adapter.core;

/** Opt-in disposable-fixture lifecycle metadata only: never request payloads or credentials. */
public final class CloseDiagnostic {
    private CloseDiagnostic() {}
    public static void record(String event, Object connection, String identity) {
        try {
            if (!Boolean.getBoolean("craftmax.closeDiagnostic")) return;
            System.getLogger("craftmax-close").log(System.Logger.Level.INFO,
                "CLOSE_DIAG time=" + System.currentTimeMillis() + " nano=" + System.nanoTime()
                + " event=" + event + " connection=" + System.identityHashCode(connection)
                + " " + identity.replaceAll("[\\r\\n]", "_"));
        } catch (RuntimeException ignored) { /* Diagnostics cannot alter lifecycle dispatch. */ }
    }
}
