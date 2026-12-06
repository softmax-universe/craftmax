package com.softmax.craftmax.adapter.core;

import java.util.function.Consumer;

/**
 * Judges and runs actions. Called on the server thread only; {@code done} must be called exactly once, on the
 * server thread, possibly on a later tick.
 */
@FunctionalInterface
public interface ActionHandler {
	void handle(Action action, Consumer<Result> done);

    /** Connection lifecycle, always on the server thread. Identity fences late closes. */
    default void opened(Object connection) {}
    default void closed(Object connection) {}
    default void afterResult(Action action) {}
    /** Admission refusals are auditable but must never execute the action. */
    default void refused(Action action, Result refusal, Consumer<Result> done) { done.accept(refusal); }

	/** Empty fixture used by isolated endpoint tests. */
	ActionHandler NO_BODIES = (a, done) -> done.accept(Result.rejected("unknown_body", "no helper " + a.body() + " on this server"));
}
