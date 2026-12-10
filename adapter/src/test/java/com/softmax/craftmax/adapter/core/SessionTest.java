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

    @Test void cachedOwnerSuccessDoesNotCrossAuthorityOrPoisonLegitimateRetry() {
        int[] runs = {0}, refreshes = {0}, audits = {0};
        Result snapshot = new Result("done", "ok", "", Map.of("owner_snapshot", Map.of("yaw", 90)));
        Session s = new Session(new ActionHandler() {
            public void handle(Action a, Consumer<Result> done) { runs[0]++; done.accept(snapshot); }
            public void afterResult(Action a) { refreshes[0]++; }
            public void refused(Action a, Result refusal, Consumer<Result> done) { audits[0]++; done.accept(refusal); }
        });
        Action owner = new Action("pose", "mc.query", "h_owner", 5, Map.of("what", "owner"));
        List<Result> got = new ArrayList<>();
        s.submit(owner, got::add);
        for (Action foreign : List.of(
                new Action("pose", "mc.query", "h_owner", 5, owner.args(), Map.of("player", "delegate", "epoch", "1")),
                new Action("pose", "mc.query", "h_other", 5, owner.args()))) {
            s.submit(foreign, got::add);
            assertEquals("authority_revoked", got.getLast().code());
            assertTrue(got.getLast().evidence().isEmpty());
            assertEquals(1, refreshes[0]);
        }
        s.submit(owner, got::add);
        assertSame(snapshot, got.getLast());
        assertEquals(1, runs[0]); assertEquals(2, refreshes[0]); assertEquals(0,audits[0],"conflicting retries do not create another terminal audit row");
    }

    @Test void inFlightIdCannotBeReattributedAndOriginalCompletionSurvives() {
        List<Consumer<Result>> pending = new ArrayList<>();
        Session s = new Session((a, done) -> pending.add(done));
        List<Result> got = new ArrayList<>();
        s.submit(action("shared"), got::add);
        s.submit(new Action("shared", "mc.goto", "h_1", 10, Map.of(), Map.of("player", "delegate")), got::add);
        assertEquals("authority_revoked", got.getLast().code());
        Result done = Result.rejected("busy", "original");
        pending.getFirst().accept(done);
        s.submit(action("shared"), got::add);
        assertSame(done, got.getLast()); assertEquals(1, pending.size());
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
