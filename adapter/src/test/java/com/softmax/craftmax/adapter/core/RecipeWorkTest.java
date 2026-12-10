package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class RecipeWorkTest {
    long now; int effects, cancels; boolean enabled = true, ready;
    Runnable callback = () -> {};
    BodyPort body = new TaskRunnerTest.World() {
        public RecipeWork.Port recipes() {
            return !enabled ? null : action -> new RecipeWork() {
                public Result tick(long time, BooleanSupplier active) {
                    callback.run();
                    if (!active.getAsBoolean() || !ready) return null;
                    effects++; return new Result("done",action.op().equals("mc.craft") ? "crafted" : "smelted","",Map.of("item","minecraft:iron_ingot","count",1));
                }
                public void cancel() { cancels++; }
                public Map<String,Object> evidence() { return Map.of("count",0); }
            };
        }
    };
    TaskRunner runner = new TaskRunner(body,()->now,(id,p)->{});
    List<Result> results = new ArrayList<>();
    Action act(String id, String op) { return new Action(id,op,"h_1",2,Map.of("item","minecraft:raw_iron","count",1)); }
    @Test void absentPortPreservesUnsupportedDefaults() {
        enabled = false;
        for (String op : RecipeWork.OPS) runner.submit(act(op,op),results::add);
        assertEquals(2,results.size()); assertTrue(results.stream().allMatch(r -> r.code().equals("unsupported"))); assertEquals(0,effects);
    }
    @Test void cookingOwnsSingleSlotAndStopLeavesNoEffectsOrLateCompletion() {
        runner.submit(act("cook","mc.smelt"),results::add); runner.tick();
        runner.submit(act("craft","mc.craft"),results::add); assertEquals("busy",results.getFirst().code());
        runner.cancel("stopped"); ready = true; runner.tick();
        assertEquals(0,effects); assertEquals(1,cancels); assertEquals("stopped",results.getLast().code()); assertEquals(Map.of("count",0),results.getLast().evidence());
    }
    @Test void callbackStopAndDeadlineFenceFinalWrite() {
        ready = true; runner.submit(act("craft","mc.craft"),results::add);
        callback = () -> runner.cancel("stopped"); runner.tick(); assertEquals(0,effects); assertEquals(1,results.size());
        callback = () -> now = 2000; runner.submit(act("cook","mc.smelt"),results::add); runner.tick(); runner.tick();
        assertEquals("deadline",results.getLast().code()); assertEquals(0,effects);
    }
    @Test void completionReleasesTheSlotAndCountsOnlyOneCommit() {
        ready = true; runner.submit(act("craft","mc.craft"),results::add); runner.tick(); runner.tick();
        assertNull(runner.activeId()); assertEquals("crafted",results.getFirst().code()); assertEquals(1,effects);
    }
}
