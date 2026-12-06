package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;

class SessionTest {
	static Action action(String id) {
		return new Action(id, "mc.goto", "h_1", 10, Map.of());
	}

	@Test void anIdRunsOnceAndAResendGetsTheStoredResult() {
		int[] runs = {0};
		Session s = new Session((a, done) -> {
			runs[0]++;
			done.accept(Result.rejected("unknown_body", "n" + runs[0]));
		});
		List<Result> got = new ArrayList<>();
		s.submit(action("a-1"), got::add);
		s.submit(action("a-1"), got::add);
		assertEquals(1, runs[0]);
		assertEquals(2, got.size());
		assertSame(got.get(0), got.get(1));
	}

	@Test void aResendWhileRunningGetsNothingNew() {
		List<Consumer<Result>> pending = new ArrayList<>();
		Session s = new Session((a, done) -> pending.add(done));
		List<Result> got = new ArrayList<>();
		s.submit(action("a-1"), got::add);
		s.submit(action("a-1"), got::add);
		assertEquals(1, pending.size());
		assertTrue(got.isEmpty());
		pending.get(0).accept(Result.rejected("busy", ""));
		assertEquals(1, got.size());
		assertThrows(IllegalStateException.class, () -> pending.get(0).accept(Result.rejected("busy", "")));
	}

	@Test void seqIncreasesByOneFromOne() {
		Session s = new Session(ActionHandler.NO_BODIES);
		assertEquals(1, s.nextSeq());
		assertEquals(2, s.nextSeq());
		assertEquals(3, s.nextSeq());
	}

	@Test void nothingIsSentAfterClose() {
		List<Consumer<Result>> pending = new ArrayList<>();
		Session s = new Session((a, done) -> pending.add(done));
		List<Result> got = new ArrayList<>();
		s.submit(action("a-1"), got::add);
		s.close();
		pending.get(0).accept(Result.rejected("busy", ""));
		s.submit(action("a-2"), got::add);
		assertTrue(got.isEmpty());
	}
}
