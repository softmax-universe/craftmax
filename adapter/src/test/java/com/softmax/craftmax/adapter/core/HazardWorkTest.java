package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class HazardWorkTest {
    static final HazardWork.View AIR=new HazardWork.View("minecraft:air",false,true,false);
    static final HazardWork.View STONE=new HazardWork.View("minecraft:stone",false,false,true);
    static class World extends TaskRunnerTest.World implements HazardWork.Port,BlockWork.Port {
        boolean enabled=true,safe=true,dry=true;
        int reads,effects;
        Runnable callback=()->{};
        Map<HazardWork.Cell,HazardWork.View> cells=new HashMap<>();
        List<HazardWork.Cell> sealed=new ArrayList<>();
        public SurvivalWork.Port survival() { return new SurvivalWork.Port() {
            public HazardWork.Port hazards() { return World.this; }
            public Result commit(Action a,BooleanSupplier active) { throw new AssertionError(); }
            public boolean found(Action a,BooleanSupplier active) { throw new AssertionError(); }
        }; }
        public BlockWork.Port blocks() { return this; }
        public boolean enabled(String op) { return enabled; }
        public HazardWork.View observe(HazardWork.Cell c,BooleanSupplier active) {
            if(!active.getAsBoolean()) return null; reads++;callback.run();return cells.getOrDefault(c,AIR);
        }
        public boolean safeDig(HazardWork.Cell c,BooleanSupplier active) { reads++;callback.run();return safe && active.getAsBoolean(); }
        public boolean dryStand(HazardWork.Cell c,BooleanSupplier active) { reads++;callback.run();return dry && active.getAsBoolean(); }
        public Result seal(HazardWork.Cell c,String liquid,String block,BooleanSupplier active) {
            callback.run();if(!active.getAsBoolean()) return null;
            effects++;sealed.add(c);cells.put(c,STONE);return new Result("done","sealed","",Map.of());
        }
        public String check(Action a,String original) { return null; }
        public String block(Action a) { return "minecraft:stone"; }
        public long breakMillis(Action a) { return 100; }
        public void progress(Action a,float f) {}
        public Map<String,Object> query(String what) { return Map.of(); }
        public Result commit(Action a,String original,BooleanSupplier active) {
            callback.run();if(!active.getAsBoolean()) return null;
            effects++;cells.put(new HazardWork.Cell(((Number)a.args().get("x")).intValue(),((Number)a.args().get("y")).intValue(),((Number)a.args().get("z")).intValue()),AIR);
            return new Result("done","broken","",Map.of());
        }
    }
    World world=new World(); long now;
    List<Result> results=new ArrayList<>();
    TaskRunner runner=new TaskRunner(world,()->now,(id,p)->{});
    void submit(String op,Map<String,Object> args) { runner.submit(new Action(op,op,"h_1",10,args),results::add); }
    void tick(int count) { for(int i=0;i<count;i++) { now+=50;runner.tick(); } }
    Map<String,Object> sealArgs=Map.of("liquid","minecraft:lava","radius",2,"block","minecraft:cobblestone");
    @Test void switchesOffMeanUnsupportedBeforeAnyWorldReadOrEffect() {
        world.enabled=false;
        for(String op:SurvivalWork.HAZARDS) { submit(op,Map.of());tick(1); }
        assertEquals(3,results.size());assertTrue(results.stream().allMatch(r->r.status().equals("rejected") && r.code().equals("unsupported")));
        assertEquals(0,world.reads);assertEquals(0,world.effects);assertEquals(0,world.moves);
    }
    @Test void sourcePrecedesNearerFlowAndProgressIsConfirmedOnly() {
        HazardWork.Cell flow=new HazardWork.Cell(0,80,1),source=new HazardWork.Cell(1,80,0);
        world.cells.put(flow,new HazardWork.View("minecraft:lava",false,false,false));
        world.cells.put(source,new HazardWork.View("minecraft:lava",true,false,false));
        submit("mc.seal_liquid",sealArgs);tick(3);
        assertEquals(List.of(source,flow),world.sealed);assertEquals("sealed",results.getLast().code());
        assertEquals(2,((List<?>)results.getLast().evidence().get("changed")).size());
    }
    @Test void unsafeStandingCellNeverPlacesAndEmptyScanIsNotSuccess() {
        world.dry=false;submit("mc.seal_liquid",sealArgs);tick(1);assertEquals("unsafe",results.getLast().code());assertEquals(0,world.effects);
        world.dry=true;submit("mc.seal_liquid",sealArgs);tick(1);assertEquals("none_found",results.getLast().code());
    }
    @Test void stopDuringObservationWinsAndCannotMutate() {
        world.callback=()->runner.cancel("stopped");submit("mc.seal_liquid",sealArgs);tick(1);
        assertEquals(1,results.size());assertEquals("stopped",results.getLast().code());assertEquals(0,world.effects);
    }
    @Test void twentySeededLiquidOrDropPitsNeverDig() {
        for(int seed=0;seed<20;seed++) {
            world.safe=false;submit("mc.dig_down",Map.of("dist",1+seed%16));tick(1);
            assertEquals("hazard",results.getLast().code());
        }
        assertEquals(0,world.effects);assertEquals(0,world.moves);
    }
    @Test void descentUsesTimedProtectedPrimitiveAndActualPosition() {
        world.pos=new Vec3(.5,80,.5);world.cells.put(new HazardWork.Cell(0,79,0),STONE);
        submit("mc.dig_down",Map.of("dist",1));tick(2);assertEquals(0,world.effects);
        tick(12);assertEquals(1,world.effects);assertEquals("descended",results.getLast().code());
        assertEquals(1,results.getLast().evidence().get("descended"));assertEquals(79,world.pos.y(),.25);
    }
    @Test void hazardAppearingDuringDigPreventsCommit() {
        world.cells.put(new HazardWork.Cell(0,79,0),STONE);submit("mc.dig_down",Map.of("dist",1));tick(1);
        world.safe=false;tick(5);assertEquals("hazard",results.getLast().code());assertEquals(0,world.effects);
    }
    @Test void escapeRequiresActualDryArrivalAndCannotInventMovement() {
        world.refuse=true;submit("mc.escape_liquid",Map.of());tick(2);assertTrue(results.isEmpty());
        world.refuse=false;tick(8);assertEquals("escaped",results.getLast().code());
        world.dry=false;submit("mc.escape_liquid",Map.of());tick(1);assertEquals("no_exit",results.getLast().code());
    }
    @Test void deadlineDuringPerceptionPreventsEffectsAndBusySharesSlot() {
        submit("mc.seal_liquid",sealArgs);submit("mc.dig_down",Map.of("dist",1));assertEquals("busy",results.getLast().code());
        world.callback=()->now=10000;tick(2);assertEquals("deadline",results.getLast().code());assertEquals(0,world.effects);
    }
}
