package com.softmax.craftmax.adapter.wire;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.function.Consumer;


/**
 * One connection's writer: a bounded queue drained to the socket by its own thread, so the server thread never
 * blocks on the network. A close follows queued messages unless the 250ms drain budget expires; a stalled
 * reader cannot retain a replaced connection forever. If the queue fills, the connection is closed:
 * the runtime reconnects and gets a fresh picture.
 */
final class Outbox implements Runnable {
	/** Close code when a slow reader lets the queue fill. */
	static final int CLOSE_OVERFLOW = 1013;

	private record Item(String text, int closeCode, String reason) {}

	private static final Item STOP = new Item(null, 0, null);

	private final Peer ws;
	private final BlockingQueue<Item> queue;
	private final Consumer<String> trace;
	private volatile boolean closing;
	private final java.util.concurrent.atomic.AtomicBoolean closeSent = new java.util.concurrent.atomic.AtomicBoolean();
	private final java.util.concurrent.CompletableFuture<Void> finished = new java.util.concurrent.CompletableFuture<>();
	static final int DRAIN_MS = 250;

	private void closePeer(int code, String reason) {
		if (closeSent.compareAndSet(false, true)) ws.close(code, reason);
	}

	Outbox(Peer ws, int capacity, Consumer<String> trace) {
		this.ws = ws;
		this.queue = new ArrayBlockingQueue<>(capacity);
		this.trace = trace;
	}

	/** Queues one message. Returns false (and closes the connection) when the queue is full. */
	boolean send(String text) {
		if (closing) return false;
		if (queue.offer(new Item(text, 0, null))) return true;
		closing = true;
		queue.clear();
		closePeer(CLOSE_OVERFLOW, "outbox full");
		return false;
	}

	/** Drain in order, but a blocked send cannot postpone transport close indefinitely. */
	synchronized void close(int code, String reason) {
		if (closing) return;
		closing = true;
		Thread.ofVirtual().name("craftmax-out-drain").start(() -> {
			try { finished.get(DRAIN_MS, java.util.concurrent.TimeUnit.MILLISECONDS); }
			catch (java.util.concurrent.TimeoutException e) { closePeer(code, reason); }
			catch (InterruptedException e) { Thread.currentThread().interrupt(); }
			catch (java.util.concurrent.ExecutionException e) { throw new IllegalStateException(e); }
		});
		if (!queue.offer(new Item(null, code, reason))) {
			queue.clear();
			closePeer(code, reason);
		}
	}

	/** Ends the writer thread (the socket is already closed). */
	void stop() {
		closing = true;
		finished.complete(null);
		queue.clear();
		queue.offer(STOP);
	}

	@Override public void run() {
		try {
			while (true) {
				Item item = queue.take();
				if (item == STOP) return;
				if (item.text() != null) {
					if (!ws.isOpen()) continue;
					trace.accept(item.text());
					ws.send(item.text());
				} else {
					closePeer(item.closeCode(), item.reason());
					return;
				}
			}
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		} catch (RuntimeException e) {
			// The socket closed under us (WebsocketNotConnectedException); the close handler cleans up.
		} finally {
			finished.complete(null);
		}
	}
}
