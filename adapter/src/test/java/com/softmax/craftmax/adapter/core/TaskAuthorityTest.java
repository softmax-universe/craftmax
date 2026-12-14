package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TaskAuthorityTest {
    final TaskRunnerTest.World world=new TaskRunnerTest.World();
    final List<Result> results=new ArrayList<>();
    final AtomicBoolean authority=new AtomicBoolean(true);
    final TaskRunner runner=new TaskRunner(world,()->0,(id,pos)->fail("no stuck"));
    Action go(String id) { return new Action(id,"mc.goto","helper",5,Map.of("x",10,"y",80,"z",0)); }
    @Test void unavailableAuthorityRefusesBeforeAnyHostMovement() {
        authority.set(false);runner.submit(go("no"),results::add,authority::get);runner.tick();
        assertEquals("interrupted",results.getFirst().code());assertEquals("rejected",results.getFirst().status());
        assertNull(runner.activeId());assertEquals(0,world.moves);
    }
    @Test void taskRetainsOriginalSupplierAcrossTicksAndBusyIncomingWork() {
        runner.submit(go("old"),results::add,authority::get);runner.tick();int before=world.moves;
        runner.submit(go("busy"),results::add,()->true);authority.set(false);runner.tick();runner.tick();
        assertEquals(List.of("busy","interrupted"),results.stream().map(Result::code).toList());
        assertEquals(before,world.moves);assertNull(runner.activeId());
    }
    @Test void hostRetainedActiveCallbackIncludesOriginalAuthority() {
        BooleanSupplier[] retained={null};
        TaskRunnerTest.World walker=new TaskRunnerTest.World() {
            public boolean walks() { return true; }
            public void navigate(Vec3 to,double radius,long now,BooleanSupplier active) { retained[0]=active; }
        };
        TaskRunner walking=new TaskRunner(walker,()->0,(id,pos)->{});
        walking.submit(go("walk"),results::add,authority::get);walking.tick();assertTrue(retained[0].getAsBoolean());
        authority.set(false);assertFalse(retained[0].getAsBoolean());walking.tick();
        assertEquals(1,results.size());assertEquals("interrupted",results.getFirst().code());
    }
    @Test void stopDoesNotRequireValidAuthority() {
        runner.submit(go("old"),results::add,authority::get);authority.set(false);
        runner.submit(new Action("stop","mc.stop","helper",5,Map.of()),results::add,authority::get);
        assertEquals(2,results.size());assertEquals("stopped",results.getFirst().code());
        assertEquals("old",results.getLast().evidence().get("cancelled"));assertNull(runner.activeId());
    }
}
