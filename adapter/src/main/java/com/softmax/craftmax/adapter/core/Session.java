package com.softmax.craftmax.adapter.core;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;

/**
 * One runtime connection's state: the event sequence and the results stored by action {@code id}.
 * Server thread only, except {@link #nextSeq()}, which is safe from any thread.
 *
 * <p>An {@code id} runs once. Sending it again returns the stored result, or nothing new while it is still
 * running, so the world never changes twice. Stored results last for the connection.
 */
public final class Session {
    private final String nonce = java.util.UUID.randomUUID().toString();
    /** Public correlation nonce, not a credential; unique to this connection. */
    public String nonce() { return nonce; }
    private String policyRevision = "";
    private boolean revisionBound;
    public String policyRevision() { return policyRevision; }
    /** Set once by authenticated hello, before server-thread publication. */
    public void policyRevision(String revision) {
        if (revisionBound) throw new IllegalStateException("revision already bound");
        policyRevision = java.util.Objects.requireNonNull(revision); revisionBound = true;
    }
	private final ActionHandler handler;
	private final Map<String, Result> results = new HashMap<>();
    private final Map<String, Action> originals = new HashMap<>();
	private final Set<String> running = new HashSet<>();
	private final java.util.concurrent.atomic.AtomicLong seq = new java.util.concurrent.atomic.AtomicLong();
	private boolean closed;
    private final java.util.function.Function<Action, Result> admission;

	public Session(ActionHandler handler) {
		this(handler, a -> null);
	}

    public Session(ActionHandler handler, java.util.function.Function<Action, Result> admission) {
        this.handler = handler; this.admission = admission;
	}

	/** The next event's {@code seq}: 1, 2, 3, ... per connection. */
	public long nextSeq() {
		return seq.incrementAndGet();
	}

	/**
	 * Runs an action, or answers a resent {@code id}. {@code reply} gets the action's one result, unless the id is
	 * still running (then it gets nothing) or the session has closed.
	 */
	public void submit(Action action, Consumer<Result> reply) {
		if (closed) return;
        Action original = originals.get(action.id());
        // Idempotency belongs to the original helper and authority attribution,
        // not to anyone who reuses its id. Never disclose/refresh a cached owner
        // observation to a delegate, nor replace the rightful owner's receipt.
        if (original != null && (!original.body().equals(action.body())
                || !original.delegation().equals(action.delegation()))) {
            reply.accept(Result.rejected("authority_revoked", "action id belongs to different authority"));
            return;
        }
		Result stored = results.get(action.id());
		if (stored != null) {
			reply.accept(stored);
            handler.afterResult(originals.get(action.id()));
			return;
		}
		if (!running.add(action.id())) return;
        originals.put(action.id(), action);
        Result refusal = admission.apply(action);
		AtomicBoolean once = new AtomicBoolean();
		Consumer<Result> complete = result -> {
			if (!once.compareAndSet(false, true)) throw new IllegalStateException("second result for " + action.id());
			running.remove(action.id());
			results.put(action.id(), result);
			if (!closed) { reply.accept(result); handler.afterResult(action); }
		};
        if (refusal == null) handler.handle(action, complete);
        else handler.refused(action, refusal, complete);
	}

	/** The id is known: finished or still running. */
	public boolean seen(String id) {
		return results.containsKey(id) || running.contains(id);
	}

	/** The connection is gone; nothing more is sent. The handler's lifecycle callback cancels tasks. */
	public void close() {
		closed = true;
	}

	public boolean closed() {
		return closed;
	}
}
