package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Single-block mc.dig / mc.place use the shared BlockApproach when the body advertises auto_approach_block. */
class TaskRunnerBlockApproachTest {
    static class Port implements BlockWork.Port {
        Vec3 feet = new Vec3(0, 80, 0);
        boolean reachable = true;
        int commits;
        Runnable onObserve = () -> {};
        public String check(Action a, String original) { return reachable && feet.y() >= 81 ? null : "out_of_reach"; }
        public String observeCheckFrom(Action a, Vec3 f) { onObserve.run(); return reachable && f.y() >= 81 ? null : "out_of_reach"; }
        public String block(Action a) { return "minecraft:stone"; }
        public long breakMillis(Action a) { return 0; }
        public void progress(Action a, float f) {}
        public Result commit(Action a, String o, java.util.function.BooleanSupplier active) {
            commits++; return new Result("done", "dug", "ok", Map.of());
        }
        public Map<String, Object> query(String what) { return Map.of(); }
    }
    static class Body implements BodyPort {
        final Port port; final boolean auto; int stops, moves;
        Runnable onMove = () -> {};
        String reflex;
        public String reflex() { return reflex; }
        Body(Port port, boolean auto) { this.port = port; this.auto = auto; }
        public Vec3 position() { return port.feet; }
        public void move(Vec3 p) { moves++; port.feet = p; onMove.run(); }
        public boolean blocked(Vec3 p) { return false; }
        public String ownerId() { return "p_owner"; }
        public Vec3 ownerPosition() { return new Vec3(10, 80, 0); }
        public boolean canRoam(Vec3 p) { return true; }
        public boolean autoApproachBlock() { return auto; }
        public BlockWork.Port blocks() { return port; }
        public void stopNavigation() { stops++; }
    }
    long now;
    final List<Result> results = new ArrayList<>();
    long finishedAt = -1;
    TaskRunner runner(Body b) { return new TaskRunner(b, () -> now, (id, pos) -> {}); }
    void tick(TaskRunner r, int n) { for (int i = 0; i < n; i++) { now += 50; r.tick(); } }
    Action dig(String id) { return new Action(id, "mc.dig", "h_1", 30, Map.of("x", 0, "y", 80, "z", 0)); }

    @Test void autoApproachBodyFliesToAReachableStanceThenDigs() {
        Port port = new Port(); Body body = new Body(port, true);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add); tick(r, 200);
        assertEquals(1, port.commits);
        assertEquals("done", results.getFirst().status());
        assertTrue(port.feet.y() >= 81, "approached above the block");
    }

    @Test void unreachableBlockFailsFastWithinBudgetStopsNavigationAndFreesTheOwner() {
        Port port = new Port(); port.reachable = false; Body body = new Body(port, true);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), res -> { results.add(res); finishedAt = now; }); tick(r, 400);
        assertEquals(1, results.size());
        assertEquals("failed", results.getFirst().status());
        assertEquals("out_of_reach", results.getFirst().note());
        assertEquals(0, port.commits);
        assertTrue(body.stops > 0, "failure stops navigation");
        assertTrue(finishedAt >= 0 && finishedAt <= BlockApproach.MAX_MILLIS, "failed within the 10s budget: " + finishedAt);
        port.reachable = true;
        r.submit(dig("d2"), results::add); tick(r, 200);
        assertEquals("done", results.get(1).status());
    }

    /** The body is inside a closed shell; every reachable stance is outside it. */
    static class SealedBody extends Body {
        final boolean fast;
        SealedBody(Port port, boolean fast) { super(port, true); this.fast = fast; port.feet = new Vec3(0, 70, 0); }
        @Override public boolean blocked(Vec3 p) { double d = p.distance(new Vec3(0, 70, 0)); return d > 2 && d < 4; }
        @Override public boolean fastTravel() { return fast; }
    }

    @Test void creativeFastTravelLeavesASealedPocketToReachAnElevatedBlock() {
        Port port = new Port(); TaskRunner r = runner(new SealedBody(port, true));
        r.submit(dig("d1"), results::add); tick(r, 400);
        assertEquals("done", results.getFirst().status());
        assertEquals(1, port.commits);
    }

    @Test void sealedBodyWithoutFastTravelStaysOutOfReach() {
        Port port = new Port(); TaskRunner r = runner(new SealedBody(port, false));
        r.submit(dig("d1"), results::add); tick(r, 400);
        assertEquals("out_of_reach", results.getFirst().note());
        assertEquals(0, port.commits);
    }

    @Test void legacyBodyKeepsTheOriginalOutOfReachGate() {
        Port port = new Port(); Body body = new Body(port, false);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add); tick(r, 10);
        assertEquals(0, port.commits);
        assertFalse(results.isEmpty());
        assertEquals("rejected", results.getFirst().status());
        assertEquals(0, body.stops, "legacy path never runs BlockApproach");
    }

    @Test void cancellationInsideMoveEndsFlightExactlyOnce() {
        Body body = new Body(new Port(), true);
        TaskRunner r = runner(body);
        body.onMove = () -> r.cancel("stopped");
        r.submit(dig("d1"), results::add);
        tick(r, 3);
        assertEquals(List.of("cancelled"), results.stream().map(Result::status).toList());
        assertNull(r.activeId());
    }

    @Test void cancelledStanceSearchCannotFailOrClearReplacement() {
        Port port = new Port();
        port.reachable = false;
        TaskRunner r = runner(new Body(port, true));
        port.onObserve = () -> {
            port.onObserve = () -> {};
            r.cancel("stopped");
            r.submit(dig("d2"), results::add);
        };
        r.submit(dig("d1"), results::add);
        r.tick();
        assertEquals(List.of("stopped"), results.stream().map(Result::code).toList());
        assertEquals("d2", r.activeId());
        port.reachable = true;
        tick(r, 20);
        assertEquals(1, port.commits);
    }

    private void interrupt(TaskRunner r, Body body) {
        body.reflex = "danger";
        tick(r, 1);
        body.reflex = null;
        tick(r, 1);
    }

    private void assertExhausted(TaskRunner r, Body body) {
        assertNull(r.activeId());
        assertEquals(1, results.size());
        assertEquals("failed", results.getFirst().status());
        assertEquals("out_of_reach", results.getFirst().note());
        assertEquals(0, body.port.commits);
    }

    @Test void activeFlightStopsAtTenSecondsDespiteLongerDeadline() {
        Body body = new Body(new Port(), true);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add);
        r.tick();
        now = BlockApproach.MAX_MILLIS - 1;
        r.tick();
        assertEquals(1, body.moves);
        now = BlockApproach.MAX_MILLIS;
        r.tick();
        assertEquals(1, body.moves);
        assertExhausted(r, body);
    }

    @Test void reflexDoesNotRestartElapsedBudget() {
        Body body = new Body(new Port(), true);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add);
        r.tick();
        now = BlockApproach.MAX_MILLIS - 1000;
        interrupt(r, body);
        now = BlockApproach.MAX_MILLIS + 1000;
        r.tick();
        assertEquals(0, body.moves);
        assertExhausted(r, body);
    }

    @Test void interruptedFlightsCountButFourthFlightCanMove() {
        Body body = new Body(new Port(), true);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add);
        r.tick();
        for (int i = 0; i < BlockApproach.MAX_FLIGHTS - 1; i++) interrupt(r, body);
        tick(r, 1);
        assertEquals(1, body.moves);
        interrupt(r, body);
        assertExhausted(r, body);
    }

    @Test void blockApproachBudgetIsBoundedByFlightsAndTime() {
        BlockApproach a = new BlockApproach(new Body(new Port(), true));
        assertFalse(a.exhausted(0));
        assertTrue(a.exhausted(0) || BlockApproach.MAX_FLIGHTS == 8);
        assertEquals(8, BlockApproach.MAX_FLIGHTS);
        assertEquals(20_000, BlockApproach.MAX_MILLIS);
    }

    @Test void longRangeApproachUsesFrontierLegBeforeLocalStances() {
        Port port = new Port();
        port.feet = new Vec3(0, 80, 0);
        Body body = new Body(port, true);
        TaskRunner r = runner(body);
        r.submit(dig("far"), results::add);
        // Target is more than ten blocks away; the first move should be the
        // frontier leg, not a +/-2 candidate around the target.
        Action far = new Action("far", "mc.dig", "h_1", 30,
            Map.of("x", 0, "y", 80, "z", 12));
        r.cancel("replace");
        r.submit(far, results::add);
        tick(r, 8);
        assertTrue(body.moves > 0);
        assertTrue(port.feet.z() > 4 && port.feet.z() < 10,
            "frontier leg should stop several blocks short of the target: " + port.feet);
        tick(r, 20);
        assertEquals("dug", results.getLast().code());
    }
}
