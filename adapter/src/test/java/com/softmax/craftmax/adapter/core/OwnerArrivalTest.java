package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class OwnerArrivalTest {
    @Test void claimCallbackMovingOwnerDefersPoseAndArrival() {
        for (boolean finalStep:List.of(false,true)) {
            int[] poses={0};
            var world=new TaskRunnerTest.World() {
                boolean ticking;
                @Override public boolean canRoam(Vec3 target) {
                    if(ticking && !finalStep) owner=new Vec3(-10,80,0);
                    return true;
                }
                @Override public void move(Vec3 p) {
                    super.move(p);
                    if(finalStep) owner=new Vec3(-10,80,0);
                }
                @Override public void faceTravelTarget(Vec3 target,BooleanSupplier active) { poses[0]++; }
            };
            world.pos=new Vec3(finalStep?8.9:9.5,80,0);
            var results=new ArrayList<Result>();
            var runner=new TaskRunner(world,()->0L,(id,pos)->{});
            runner.submit(new Action("owner","mc.goto","h_1",10,Map.of()),results::add);
            world.ticking=true;
            runner.tick();
            assertTrue(results.isEmpty()); assertEquals(0,poses[0]); assertNotNull(runner.activeId());
        }
    }
    @Test void followDurationKeepsPrecedenceWhenValidationCrossesDeadline() {
        for (boolean duringPose:List.of(false,true)) {
            long[] now={0};
            var world=new TaskRunnerTest.World() {
                boolean ticking;
                @Override public boolean canRoam(Vec3 target) {
                    if(ticking && !duringPose) now[0]=1000;
                    return true;
                }
                @Override public void faceTravelTarget(Vec3 target,BooleanSupplier active) { now[0]=1000; }
            };
            world.pos=new Vec3(9.5,80,0);
            var results=new ArrayList<Result>();
            var runner=new TaskRunner(world,()->now[0],(id,pos)->{});
            runner.submit(new Action("follow","mc.follow","h_1",1,Map.of("seconds",1)),results::add);
            world.ticking=true;
            runner.tick();
            assertEquals(1,results.size());
            assertEquals("done",results.getFirst().status());
            assertEquals("deadline_reached",results.getFirst().code());
        }
    }
    @Test void validationSpendingDeadlineCannotReportArrival() {
        long[] now={0}; int[] poses={0};
        var world=new TaskRunnerTest.World() {
            boolean ticking;
            @Override public boolean canRoam(Vec3 target) { if(ticking)now[0]=1000; return true; }
            @Override public void faceTravelTarget(Vec3 target,BooleanSupplier active) { poses[0]++; }
        };
        world.pos=new Vec3(9.5,80,0);
        var results=new ArrayList<Result>();
        var runner=new TaskRunner(world,()->now[0],(id,pos)->{});
        runner.submit(new Action("owner","mc.goto","h_1",1,Map.of()),results::add);
        world.ticking=true;
        runner.tick();
        assertEquals(0,poses[0]); assertEquals(1,results.size());
        assertEquals("timed_out",results.getFirst().status());
        assertEquals("deadline",results.getFirst().code());
    }
}
