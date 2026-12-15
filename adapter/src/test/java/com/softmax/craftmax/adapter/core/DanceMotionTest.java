package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Offline geometry checks of the planner's suggested dance, not live-model proof. */
class DanceMotionTest {
    record Motion(List<Vec3> samples, long duration) {}

    Motion fly(List<Vec3> targets, int radius) {
        var world = new TaskRunnerTest.World();
        world.pos = new Vec3(-5, 78, -1);
        long[] now = {0};
        var runner = new TaskRunner(world, () -> now[0], (id, pos) -> {});
        var samples = new ArrayList<Vec3>();
        samples.add(world.pos);
        for (int i = 0; i < targets.size(); i++) {
            var target = targets.get(i);
            var receipts = new ArrayList<Result>();
            runner.submit(new Action("dance-" + i, "mc.goto", "h_pip", 5,
                Map.of("x", target.x(), "y", target.y(), "z", target.z(), "r", radius)), receipts::add);
            for (int tick = 0; receipts.isEmpty() && tick < 100; tick++) {
                now[0] += 50;
                runner.tick();
                samples.add(world.pos);
            }
            assertEquals(1, receipts.size());
            assertEquals("arrived", receipts.getFirst().code());
        }
        return new Motion(samples, now[0]);
    }

    int reversals(Motion motion) {
        Vec3 previous = null;
        int count = 0;
        for (int i = 1; i < motion.samples.size(); i++) {
            var step = motion.samples.get(i).minus(motion.samples.get(i - 1));
            if (Math.hypot(step.x(), step.z()) <= .01) continue;
            if (previous != null && step.x() * previous.x() + step.z() * previous.z() < -.01) count++;
            previous = step;
        }
        return count;
    }

    @Test void sixWideAlternatingWaypointsGiveVisibleLocalReversalsAndReturn() {
        var origin = new Vec3(-5, 78, -1);
        var targets = new ArrayList<Vec3>();
        for (int i = 0; i < 6; i++) targets.add(origin.add(i % 2 == 0 ? 2 : -2, 0, 0));
        targets.add(origin);
        var motion = fly(targets, 1);
        assertTrue(motion.duration >= 1000);
        assertTrue(reversals(motion) >= 4);
        assertTrue(motion.samples.stream().anyMatch(p -> p.distance(origin) >= .5));
        assertTrue(motion.samples.stream().allMatch(p -> p.distance(origin) <= 4));
        assertTrue(motion.samples.getLast().distance(origin) <= 1);
    }

    @Test void fiveVerticalBouncesHaveTwoBlockExcursionsOnEveryLeg() {
        var world = new TaskRunnerTest.World();
        world.pos = new Vec3(-5, 78, -1);
        long[] now = {0};
        var runner = new TaskRunner(world, () -> now[0], (id, pos) -> {});
        // Fixed endpoints, not offsets recomputed from tolerance-shifted arrivals.
        var low = world.pos;
        var high = low.add(0, 4, 0);
        for (int cycle = 0; cycle < 5; cycle++) {
            for (var target : List.of(high, low)) {
                var start = world.pos;
                long started = now[0];
                var receipts = new ArrayList<Result>();
                runner.submit(new Action("bounce-" + cycle + "-" + target.y(), "mc.goto", "h_pip", 5,
                    Map.of("x", target.x(), "y", target.y(), "z", target.z(), "r", 1)), receipts::add);
                for (int tick = 0; receipts.isEmpty() && tick < 100; tick++) {
                    now[0] += 50;
                    runner.tick();
                }
                assertEquals(1, receipts.size());
                assertEquals("done", receipts.getFirst().status());
                assertEquals("arrived", receipts.getFirst().code());
                double vertical = world.pos.y() - start.y();
                assertTrue(target == high ? vertical >= 2 : vertical <= -2,
                    "each of the ten bounce legs must move >=2 blocks in the requested direction");
                assertTrue(now[0] > started, "an arrived receipt alone is not a bounce");
                assertTrue(world.pos.distance(target) <= 1);
                assertEquals(low.x(), world.pos.x());
                assertEquals(low.z(), world.pos.z());
            }
        }
    }

    @Test void touchingVerticalArrivalSpheresCanSwallowAllFiveBounces() {
        var origin = new Vec3(-5, 78, -1);
        var targets = new ArrayList<Vec3>();
        for (int cycle = 0; cycle < 5; cycle++) {
            targets.add(origin.add(0, 1, 0)); // y=79
            targets.add(origin.add(0, -1, 0)); // y=77
        }
        var motion = fly(targets, 1);
        assertEquals(500, motion.duration); // ten arrival checks, no movement ticks
        assertTrue(motion.samples.stream().allMatch(origin::equals));
    }

    @Test void arrivedReceiptsAloneDoNotProveADance() {
        var origin = new Vec3(-5, 78, -1);
        var nudges = fly(List.of(origin.add(1, 0, 0), origin, origin.add(-1, 0, 0), origin), 1);
        assertEquals(0, reversals(nudges));
        assertTrue(nudges.samples.stream().allMatch(origin::equals));
        // Larger arrival radii can swallow even the suggested two-block offsets.
        var wideTolerance = fly(List.of(origin.add(2, 0, 0), origin.add(-2, 0, 0), origin), 3);
        assertEquals(0, reversals(wideTolerance));
    }
}
