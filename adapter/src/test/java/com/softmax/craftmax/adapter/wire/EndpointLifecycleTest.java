package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;

import com.softmax.craftmax.adapter.core.ActionHandler;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.Test;

class EndpointLifecycleTest {
	@Test void shutdownDuringOnStartReleasesTheListeningSocket() throws Exception {
		var entered = new CountDownLatch(1);
		var resume = new CountDownLatch(1);
		var selector = new AtomicReference<Thread>();
		var failure = new AtomicReference<Throwable>();
		Logger log = Logger.getAnonymousLogger();
		log.setUseParentHandlers(false);
		log.addHandler(new Handler() {
			@Override public void publish(LogRecord record) {
				if (!record.getMessage().startsWith("endpoint listening")) return;
				Thread thread = Thread.currentThread();
				selector.set(thread);
				thread.setUncaughtExceptionHandler((t, error) -> failure.set(error));
				entered.countDown();
				try {
					assertTrue(resume.await(5, TimeUnit.SECONDS), "onStart was not released");
				} catch (InterruptedException e) {
					Thread.currentThread().interrupt();
					throw new AssertionError(e);
				}
			}
			@Override public void flush() {}
			@Override public void close() {}
		});
		Endpoint endpoint = new Endpoint(EndpointConfig.of("127.0.0.1", 0, "test", "lifecycle"),
			SpecExamplesTest.SCHEMAS, Runnable::run, ActionHandler.NO_BODIES, log);
		endpoint.start();
		try {
			assertTrue(entered.await(5, TimeUnit.SECONDS), "onStart did not run");
			int port = endpoint.getPort();
			// TCP bind has completed, but onStart has not scheduled liveness yet.
			// shutdown's bounded stop returns while the callback remains held here.
			endpoint.shutdown();
			resume.countDown();
			selector.get().join(5000);
			assertFalse(selector.get().isAlive(), "selector did not stop");
			assertNull(failure.get(), () -> "late onStart failed: " + failure.get());
			try (ServerSocket replacement = new ServerSocket()) {
				replacement.setReuseAddress(true);
				replacement.bind(new InetSocketAddress("127.0.0.1", port));
			}
		} finally {
			resume.countDown();
			endpoint.shutdown();
		}
	}
}
