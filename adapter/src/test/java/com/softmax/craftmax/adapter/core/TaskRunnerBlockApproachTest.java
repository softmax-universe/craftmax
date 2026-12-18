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
        public String check(Action a, String original) { return reachable && feet.y() >= 81 ? null : "out_of_reach"; }
        public String observeCheckFrom(Action a, Vec3 f) { return reachable && f.y() >= 81 ? null : "out_of_reach"; }
        public String block(Action a) { return "minecraft:stone"; }
        public long breakMillis(Action a) { return 0; }
        public void progress(Action a, float f) {}
        public Result commit(Action a, String o, java.util.function.BooleanSupplier active) {
            commits++; return new Result("done", "dug", "ok", Map.of());
        }
        public Map<String, Object> query(String what) { return Map.of(); }
    }
    static class Body implements BodyPort {
        final Port port; final boolean auto; int stops;
        Body(Port port, boolean auto) { this.port = port; this.auto = auto; }
        public Vec3 position() { return port.feet; }
        public void move(Vec3 p) { port.feet = p; }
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

    @Test void legacyBodyKeepsTheOriginalOutOfReachGate() {
        Port port = new Port(); Body body = new Body(port, false);
        TaskRunner r = runner(body);
        r.submit(dig("d1"), results::add); tick(r, 10);
        assertEquals(0, port.commits);
        assertFalse(results.isEmpty());
        assertEquals("rejected", results.getFirst().status());
        assertEquals(0, body.stops, "legacy path never runs BlockApproach");
    }

    @Test void blockApproachBudgetIsBoundedByFlightsAndTime() {
        BlockApproach a = new BlockApproach(new Body(new Port(), true));
        assertFalse(a.exhausted(0));
        assertTrue(a.exhausted(0) || BlockApproach.MAX_FLIGHTS == 4);
        assertEquals(10_000, BlockApproach.MAX_MILLIS);
    }
}
