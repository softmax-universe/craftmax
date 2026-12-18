package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class SurvivalWorkTest {
    static class World extends TaskRunnerTest.World {
        boolean enabled=true,found;
        int commits,reads;
        Map<String,Object> progress=Map.of();
        Runnable callback=()->{};
        public SurvivalWork.Port survival() {
            return !enabled?null:new SurvivalWork.Port() {
                public Result commit(Action a,BooleanSupplier active) {
                    callback.run();
                    if(!active.getAsBoolean()) return null;
                    commits++;
                    return new Result("done",switch(a.op()) {case "mc.torch"->"lit";case "mc.harvest"->"harvested";default->"sown";},"",Map.of());
                }
                public boolean found(Action a,BooleanSupplier active) { reads++; callback.run(); return active.getAsBoolean() && found; }
                public Map<String,Object> evidence(Action a) { return progress; }
            };
        }
    }
    World world=new World(); long now;
    List<Result> results=new ArrayList<>();
    TaskRunner runner=new TaskRunner(world,()->now,(id,p)->{});
    Action act(String op,Map<String,Object> args,int seconds) {return new Action(op,op,"h_1",seconds,args);}
    @Test void missingHostPortIsUnsupportedAndNeverExecutes() {
        world.enabled=false;
        for(String op:SurvivalWork.OPS) runner.submit(act(op,Map.of(),5),results::add);
        assertEquals(SurvivalWork.OPS.size(),results.size());assertTrue(results.stream().allMatch(r->r.code().equals("unsupported")));assertEquals(0,world.commits);
        for(String op:List.of("mc.craft","mc.smelt","mc.attack","mc.eat","mc.sleep")) runner.submit(act(op,Map.of(),5),results::add);
        assertEquals(SurvivalWork.OPS.size()+5,results.size());assertTrue(results.stream().allMatch(r->r.code().equals("unsupported")));
    }
    @Test void enabledMutationUsesSharedSlotAndStopRevokesCallbackBeforeEffect() {
        runner.submit(act("mc.torch",Map.of(),5),results::add);
        runner.submit(act("mc.harvest",Map.of(),5),results::add); assertEquals("busy",results.getFirst().code());
        world.callback=()->runner.cancel("stopped"); runner.tick();
        assertEquals(0,world.commits);assertEquals("stopped",results.getLast().code());assertEquals(2,results.size());
        world.callback=()->{};runner.submit(act("mc.torch",Map.of(),5),results::add);runner.tick();
        assertEquals(1,world.commits);assertEquals("lit",results.getLast().code());assertNull(runner.activeId());
    }
    @Test void partialHarvestCancellationRetainsOnlyConfirmedProgress() {
        world.callback=()-> {world.progress=Map.of("changed",2,"replanted",1);runner.cancel("stopped");};
        runner.submit(act("mc.harvest",Map.of("crop","wheat","count",3),5),results::add);runner.tick();
        assertEquals(1,results.size());assertEquals("stopped",results.getFirst().code());
        assertEquals(Map.of("changed",2,"replanted",1),results.getFirst().evidence());assertEquals(0,world.commits);
    }
    @Test void deadlineCallbackCannotTurnIntoSuccess() {
        world.callback=()->now=1000;
        runner.submit(act("mc.torch",Map.of(),1),results::add);runner.tick();runner.tick();
        assertEquals(0,world.commits);assertEquals("deadline",results.getLast().code());
    }
    @Test void actualExplorationMovementCompletesButDoesNotMutateTerrain() {
        runner.submit(act("mc.explore",Map.of("seconds",5,"distance",16,"dir","east"),10),results::add);
        for(int i=0;i<60 && results.isEmpty();i++) {now+=50;runner.tick();}
        assertEquals("explored",results.getLast().code());assertTrue(world.moves>0);assertEquals(0,world.commits);
        assertEquals(false,results.getLast().evidence().get("found"));
        assertTrue(world.pos.distance(new Vec3(16,80,0))<=1);
    }
    @Test void targetSearchUsesVisibleHostPortAndAbsenceIsNotSuccess() {
        runner.submit(act("mc.explore",Map.of("seconds",1,"block","minecraft:diamond_ore"),5),results::add);
        now=1000;runner.tick();assertEquals("none_found",results.getLast().code());assertTrue(world.reads>0);
        world.found=true; runner.submit(act("mc.explore",Map.of("seconds",1,"block","minecraft:diamond_ore"),5),results::add);runner.tick();
        assertEquals("explored",results.getLast().code());assertEquals(true,results.getLast().evidence().get("found"));
    }
    @Test void roamRejectionNeverMovesAndStopDuringPerceptionWins() {
        world.allowed=false;runner.submit(act("mc.explore",Map.of("seconds",5),10),results::add);runner.tick();
        assertEquals("not_in_claim",results.getLast().code());assertEquals(0,world.moves);
        world.allowed=true;world.found=true;world.callback=()->runner.cancel("killed");
        runner.submit(act("mc.explore",Map.of("seconds",5,"block","minecraft:stone"),10),results::add);runner.tick();
        assertEquals("killed",results.getLast().code());assertEquals(2,results.size());assertEquals(0,world.moves);
    }
}
