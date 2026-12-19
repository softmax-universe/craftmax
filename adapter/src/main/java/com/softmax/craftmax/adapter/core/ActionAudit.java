package com.softmax.craftmax.adapter.core;

import java.util.function.Consumer;

/** Audit failure must latch work off, never prevent another helper's cancellation callback. */
public final class ActionAudit {
    @FunctionalInterface public interface Writer { void write(Action a, String owner, String session, Result result); }
    private final Writer writer;
    private final Consumer<RuntimeException> failure;
    private boolean healthy = true;
    public ActionAudit(Writer writer, Consumer<RuntimeException> failure) { this.writer = writer; this.failure = failure; }
    public boolean healthy() { return healthy; }
    public void finish(Action a, String owner, String session, Result r, Consumer<Result> done) {
        attempt(() -> writer.write(a, owner, session, r));
        // Terminal delivery/session retirement must run even when the audit disk is unavailable.
        done.accept(r);
    }
    public void attempt(Runnable write) {
        try { write.run(); }
        catch (RuntimeException e) {
            boolean first = healthy; healthy = false;
            if (first) failure.accept(e);
        }
    }
}
