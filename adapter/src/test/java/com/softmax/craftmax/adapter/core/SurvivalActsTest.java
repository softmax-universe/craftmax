package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class SurvivalActsTest {
    static class World extends TaskRunnerTest.World {
        int commits, finishAfter = 3;
        public SurvivalWork.Port survival() {
            return new SurvivalWork.Port() {
                public Result commit(Action a, BooleanSupplier active) {
                    if (!active.getAsBoolean()) return null;
                    return ++commits < finishAfter ? null : new Result("done", "attacked", "", Map.of("mob", a.args().get("mob"), "killed", true));
                }
                public boolean found(Action a, BooleanSupplier active) { return false; }
                public Map<String,Object> evidence(Action a) { return Map.of("mob", a.args().get("mob"), "killed", false); }
            };
        }
    }
    World world = new World(); long now;
    List<Result> results = new ArrayList<>();
    TaskRunner runner = new TaskRunner(world, () -> now, (id, p) -> {});
    Action attack(int seconds) { return new Action("a1", "mc.attack", "h_1", seconds, Map.of("mob", "minecraft:zombie")); }

    @Test void attackHoldsTheTaskSlotAndIsCommittedEveryTickUntilItReportsAResult() {
        assertTrue(SurvivalWork.supports("mc.attack"));
        assertFalse(SurvivalWork.OPS.contains("mc.attack"), "the original four keep their own set");
        runner.submit(attack(10), results::add);
        assertEquals("a1", runner.activeId());
        runner.tick(); runner.tick();
        assertTrue(results.isEmpty()); assertEquals(2, world.commits);
        runner.submit(new Action("d", "mc.goto", "h_1", 5, Map.of("x", 1, "y", 0, "z", 0)), results::add);
        assertEquals("busy", results.removeFirst().code());
        runner.tick();
        assertEquals("attacked", results.getFirst().code()); assertNull(runner.activeId());
    }
    @Test void deadlineAndStopReportAnUnfinishedFightAsNotKilled() {
        world.finishAfter = Integer.MAX_VALUE;
        runner.submit(attack(2), results::add);
        runner.tick(); now = 2000; runner.tick();
        assertEquals("timed_out", results.getFirst().status());
        assertEquals(false, results.getFirst().evidence().get("killed"));
        runner.submit(attack(5), results::add); runner.tick();
        runner.cancel("stopped");
        assertEquals("stopped", results.getLast().code());
        assertEquals(false, results.getLast().evidence().get("killed"));
    }
}
